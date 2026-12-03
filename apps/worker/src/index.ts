import { completeLogin } from './application/login';
import { authorizationUrl, identify, type GoogleConfig } from './adapters/google';
import { digest, sessionStore } from './adapters/sessions';
import { CalendarError } from './application/calendar';
import {refreshAlarm,type SlackEnv} from './adapters/slack';
import {slackCallback,slackSettings} from './slack-settings';
import { personalApi,reply } from './calendar-api';
import { dispatchDue, runJob } from './generation';
export { SlackSchedule } from './slack-schedule';

type Env = GoogleConfig & SlackEnv;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const denied = () => json({ error: 'unauthorized' }, 401);

async function auth(request: Request, env: Env, path: string) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: 'login_unavailable' }, 503);
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return json({ error: 'expected_json' }, 415);
  }
  const body = await request.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'invalid_request' }, 400);
  const store = sessionStore(env.DB);
  if (path === '/auth/start') {
    const { challenge, redirect } = body;
    const loopback = typeof redirect === 'string' && /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/$/.exec(redirect);
    if (typeof challenge !== 'string' || !tokenPattern.test(challenge) || typeof redirect !== 'string' ||
        !loopback || Number(loopback[1]) > 65535) {
      return json({ error: 'invalid_request' }, 400);
    }
    const { state, nonce } = await store.begin(challenge, redirect);
    return json({ state, url: authorizationUrl(env.GOOGLE_CLIENT_ID, redirect, challenge, state, nonce) });
  }
  const { code, verifier, state } = body;
  if (typeof code !== 'string' || !code || code.length > 4096 || typeof verifier !== 'string' ||
      !tokenPattern.test(verifier) || typeof state !== 'string' || !tokenPattern.test(state)) {
    return json({ error: 'invalid_request' }, 400);
  }
  const result = await completeLogin({ ...store, identify: (c, v, a) => identify(env, c, v, a) },
    state, await digest(verifier), code, verifier);
  return result ? json(result) : denied();
}

export default {
  async scheduled(_event:ScheduledController,env:Env) {
    const refresh=async()=>{
      const dirty=await env.DB.prepare('SELECT owner FROM schedule_dirty ORDER BY rowid LIMIT 12').all<{owner:string}>();
      await Promise.all(dirty.results.map(item=>refreshAlarm(env,item.owner)));
    };
    await Promise.all([dispatchDue(env),refresh()]);
  },
  async queue(batch:MessageBatch<{id:string}>,env:Env) {
    for(const message of batch.messages) {
      if(typeof message.body?.id==='string') await runJob(env,message.body.id);
      message.ack();
    }
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if(path==='/slack/callback' && request.method==='GET')return slackCallback(env,new URL(request.url));
    if(path==='/local/slack/authorize' && env.SLACK_API && request.method==='GET'){
      const mock=new URL(env.SLACK_REDIRECT_URI);
      mock.search=new URLSearchParams({state:new URL(request.url).searchParams.get('state')??'',code:crypto.randomUUID()}).toString();
      return Response.redirect(mock.href,302);
    }
    if (path === '/health') {
      return request.method === 'GET' ? json({ status: 'ok' }) : new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }
    if (path === '/auth/start' || path === '/auth/exchange') return auth(request, env, path);
    if (!path.startsWith('/api/')) return new Response(null, { status: 404 });
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '');
    if (!match?.[1]) return denied();
    const store = sessionStore(env.DB);
    const hash = await digest(match[1]);
    const userId = await store.lookup(hash);
    if (!userId) return denied();
    if (path === '/api/session' && request.method === 'DELETE') {
      await store.revoke(hash);
      return new Response(null, { status: 204 });
    }
    // All personal routes share this owner check before reading or writing any resources.
    const [, , group, owner, resource] = path.split('/');
    if (group !== 'users' || owner !== encodeURIComponent(userId)) return json({ error: 'not_found' }, 404);
    if (resource === 'calendar' && path === `/api/users/${owner}/calendar` && request.method === 'GET') {
      return json({ userId, icons: [] });
    }
    try {
      const parts=path.split('/').slice(4);
      if(parts[0]==='slack' && request.method==='POST')return reply(await slackSettings(env,userId,request,parts[1]));
      const result=await personalApi(request,env,userId,parts);
      if(parts[0]==='months' && parts.length===2 && result.status===201)await refreshAlarm(env,userId);
      return result;
    }
    catch(error) {
      if(error instanceof CalendarError) return reply({error:error.message},error.status);
      if(error instanceof SyntaxError) return reply({error:'JSONの形式を確認してください。'},400);
      throw error;
    }
  },
};
