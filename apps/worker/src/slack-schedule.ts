import { DurableObject } from 'cloudflare:workers';

// SQLite-backed namespace for the scheduling implementation in issue #14.
export class SlackSchedule extends DurableObject {}
