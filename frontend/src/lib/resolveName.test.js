import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSesame, resolveName } from "./resolveName.js";

const M42 = `# M42\t#Q347336
#=Sc=Simbad (CDS, via client/server):    1    99ms
%@ @810146
%C.0 HII
%J 83.82010000 -5.38760000 = 05 35 16.8    -05 23 15
%J.E [5000 5000 90] D 2022A&A...661A..38P
%I.0 M  42`;

test("reads the position from Sesame's answer", () => {
  assert.deepEqual(parseSesame(M42), { ra: 83.8201, dec: -5.3876 });
  assert.equal(parseSesame("# Zzz\t#Q1\n#! *** Nothing found ***"), null);
});

test("tries the next mirror when one fails or doesn't know the name", async () => {
  const asked = [];
  const fakeFetch = async (url) => {
    asked.push(url);
    if (asked.length === 1) throw new Error("down");
    if (asked.length === 2) return { ok: true, text: async () => "# M42\t#Q1" };
    return { ok: true, text: async () => M42 };
  };
  assert.deepEqual(await resolveName("M42", { fetchImpl: fakeFetch }), { ra: 83.8201, dec: -5.3876 });
  assert.equal(asked.length, 3);
  assert.ok(asked[0].endsWith("?M42"));
  const none = async () => ({ ok: true, text: async () => "" });
  assert.equal(await resolveName("Nope", { fetchImpl: none }), null);
});
