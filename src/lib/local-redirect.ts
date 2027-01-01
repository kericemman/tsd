import { NextResponse } from "next/server";

/**
 * Redirect within this site. A relative Location keeps visitors on the public
 * host: behind Nginx, request.url holds the internal localhost address.
 */
export function localRedirect(path: string, status: 303 | 307 = 303): NextResponse {
  if (!/^\/(?![/\\])/.test(path) || /[\u0000-\u001f\\]/.test(path))
    throw new Error("Local redirects need a path on this site");
  return new NextResponse(null, { status, headers: { Location: path } });
}
