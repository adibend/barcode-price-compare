/** Minimal Firestore REST client for the Worker (service-account access). */
import { serviceToken, type ServiceAccount } from './auth';

type Value = { stringValue?: string; integerValue?: string; booleanValue?: boolean; timestampValue?: string; nullValue?: null };
export type Doc = Record<string, string | number | boolean | null>;

function toValue(v: string | number | boolean | null): Value {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(Math.trunc(v)) };
  return { stringValue: v };
}

function fromFields(fields: Record<string, Value> = {}): Doc {
  const out: Doc = {};
  for (const [k, v] of Object.entries(fields)) {
    if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('booleanValue' in v) out[k] = Boolean(v.booleanValue);
    else if ('stringValue' in v) out[k] = v.stringValue ?? '';
    else if ('timestampValue' in v) out[k] = v.timestampValue ?? '';
    else out[k] = null;
  }
  return out;
}

export class Firestore {
  private readonly root: string;

  constructor(private readonly sa: ServiceAccount, private readonly fetcher: typeof fetch = fetch) {
    this.root = `projects/${sa.project_id}/databases/(default)/documents`;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await serviceToken(this.sa, this.fetcher);
    return this.fetcher(`https://firestore.googleapis.com/v1/${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
  }

  async get(path: string): Promise<Doc | null> {
    const res = await this.call(`${this.root}/${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`firestore get ${res.status}`);
    return fromFields(((await res.json()) as { fields?: Record<string, Value> }).fields);
  }

  /** Creates the document only if it does not exist. Returns false when it already did. */
  async create(path: string, doc: Doc): Promise<boolean> {
    const res = await this.call(`${this.root}:commit`, {
      method: 'POST',
      body: JSON.stringify({
        writes: [{ update: { name: `${this.root}/${path}`, fields: Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, toValue(v)])) }, currentDocument: { exists: false } }],
      }),
    });
    if (res.status === 409 || res.status === 400) return false;
    if (!res.ok) throw new Error(`firestore create ${res.status}`);
    return true;
  }

  async patch(path: string, doc: Doc): Promise<void> {
    const mask = Object.keys(doc).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    const res = await this.call(`${this.root}/${path}?${mask}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, toValue(v)])) }),
    });
    if (!res.ok) throw new Error(`firestore patch ${res.status}`);
  }

  /** Atomic increment; returns the new value. */
  async increment(path: string, field: string, by = 1): Promise<number> {
    const res = await this.call(`${this.root}:commit`, {
      method: 'POST',
      body: JSON.stringify({
        writes: [{ transform: { document: `${this.root}/${path}`, fieldTransforms: [{ fieldPath: field, increment: { integerValue: String(by) } }] } }],
      }),
    });
    if (!res.ok) throw new Error(`firestore increment ${res.status}`);
    const body = (await res.json()) as { writeResults: { transformResults?: Value[] }[] };
    return Number(body.writeResults[0]?.transformResults?.[0]?.integerValue ?? by);
  }

  /** Newest documents of a collection by an ISO time field, optionally only those since a time. */
  async newest(collection: string, field: string, limit = 200, since = ''): Promise<(Doc & { id: string })[]> {
    const res = await this.call(`${this.root}:runQuery`, {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collection }],
          ...(since ? { where: { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: since } } } } : {}),
          orderBy: [{ field: { fieldPath: field }, direction: 'DESCENDING' }],
          limit,
        },
      }),
    });
    if (!res.ok) throw new Error(`firestore query ${res.status}`);
    const rows = (await res.json()) as { document?: { name: string; fields?: Record<string, Value> } }[];
    return rows.flatMap((r) => (r.document ? [{ id: r.document.name.split('/').pop() as string, ...fromFields(r.document.fields) }] : []));
  }

  async list(collection: string, pageSize = 300): Promise<(Doc & { id: string })[]> {
    const res = await this.call(`${this.root}/${collection}?pageSize=${pageSize}`);
    if (!res.ok) throw new Error(`firestore list ${res.status}`);
    const body = (await res.json()) as { documents?: { name: string; fields?: Record<string, Value> }[] };
    return (body.documents ?? []).map((d) => ({ id: d.name.split('/').pop() as string, ...fromFields(d.fields) }));
  }
}
