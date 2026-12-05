import { WorkerEntrypoint } from 'cloudflare:workers';

export class CloudImageEditor extends WorkerEntrypoint<{ IMAGE_MODEL?: Ai }> {
  async available() { return !!this.env.IMAGE_MODEL; }

  async run(model: string, input: { multipart: {body:ReadableStream; contentType:string} }) {
    if (!this.env.IMAGE_MODEL || model !== '@cf/black-forest-labs/flux-2-klein-4b') {
      throw new Error('Workers AI の画像編集モデルに接続できません。');
    }
    const result = await this.env.IMAGE_MODEL.run(model, input);
    if (!result.image) throw new Error('画像生成結果が空です。');
    return { image: result.image };
  }
}
