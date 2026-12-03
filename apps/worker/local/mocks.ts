import { WorkerEntrypoint } from 'cloudflare:workers';
import fixture from './fixture.png';

type MultipartInput = { multipart: { body: ReadableStream; contentType: string } };

export class LocalAI extends WorkerEntrypoint {
  async run(model: string, input: MultipartInput) {
    if (model !== '@cf/black-forest-labs/flux-2-klein-4b') throw new Error('Unsupported local model');
    const form = await new Response(input.multipart.body, {
      headers: { 'content-type': input.multipart.contentType },
    }).formData();
    if (!form.get('prompt')) throw new Error('Missing prompt');
    return { image: btoa(String.fromCharCode(...new Uint8Array(fixture))) };
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== '/api/users.setPhoto') {
      return new Response(null, { status: 404 });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const form = await request.formData();
    const image = form.get('image');
    if (typeof image !== 'object' || !image?.size) {
      return Response.json({ ok: false, error: 'no_image' });
    }
    return Response.json({ ok: true });
  },
};
