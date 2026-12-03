export { SlackSchedule } from './slack-schedule';

export default {
  fetch(request: Request): Response {
    if (new URL(request.url).pathname !== '/health') {
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }
    return Response.json({ status: 'ok' });
  },
};
