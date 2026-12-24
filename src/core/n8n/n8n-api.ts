// What Boilerlift relies on in the n8n public API: where it lives, how an update lands as a draft and since which n8n
// version (ADR 0003), and what its error statuses mean.

/** Where the public API lives on the instance. */
export const API_PATH = '/api/v1';

/**
 * The workflow link: the url of a workflow in the n8n editor of its instance, `<target url>/workflow/<id>`. `url` is the
 * target url as the config parser leaves it: no trailing slash, any path prefix (such as `/n8n`) kept.
 */
export function workflowLink(url: string, id: string): string {
  return `${url}/workflow/${id}`;
}

/** The query parameter that makes an update land as a draft. Its presence in the API spec means drafts are supported. */
export const DRAFT_PARAM = 'publishIfActive';

/** The first n8n version whose public API takes DRAFT_PARAM. */
export const MIN_N8N_VERSION = '2.35.0';

/** The n8n version of the instance, as its API spec gives it (`x-n8n-version`), when it does and it reads as a version. */
export function n8nVersionOf(spec: string): string | undefined {
  return /^\s*x-n8n-version:\s*['"]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)['"]?\s*$/m.exec(spec)?.[1];
}

/** The scope an n8n API key needs to list the credentials (`GET /api/v1/credentials`); a key without it answers 403. */
export const CREDENTIAL_LIST_SCOPE = 'credential:list';

/** The scope an n8n API key needs to list the community packages (`GET /api/v1/community-packages`); a key without it answers 403. */
export const COMMUNITY_PACKAGE_LIST_SCOPE = 'communityPackage:list';

/** The next step when the instance rejects the API key. */
export const API_KEY_HINT = 'Create a key in n8n → Settings → n8n API, then set it as the apiKey of the target in boilerlift.config.ts, through the environment variable it reads';

/** What an HTTP error from the public API means: the API key is rejected (401, 403), nothing is there (404), or other. */
export function classifyHttpError(status: number): 'key-rejected' | 'not-found' | 'other' {
  if (status === 401 || status === 403) {
    return 'key-rejected';
  }
  return status === 404 ? 'not-found' : 'other';
}
