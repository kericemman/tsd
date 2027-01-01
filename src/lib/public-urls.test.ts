import assert from "node:assert/strict";
import test from "node:test";
import { appUrl, publicSiteUrl } from "./public-urls";

function withEnvironment(values: Record<string, string | undefined>, run: () => void) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("public URL defaults to TSD and accepts an HTTPS deployment override", () => {
  withEnvironment({ PUBLIC_SITE_URL: undefined }, () => {
    assert.equal(publicSiteUrl(), "https://techstoriesdaily.com");
  });
  withEnvironment({ PUBLIC_SITE_URL: "https://preview.techstoriesdaily.com/path" }, () => {
    assert.equal(publicSiteUrl(), "https://preview.techstoriesdaily.com");
  });
});

test("absolute application URL allows loopback and rejects non-HTTPS production hosts", () => {
  withEnvironment({ APP_URL: "http://localhost:3000" }, () => {
    assert.equal(appUrl(), "http://localhost:3000");
  });
  withEnvironment({ APP_URL: "http://techstoriesdaily.com" }, () => {
    assert.throws(() => appUrl(), /must use HTTPS outside localhost/);
  });
});
