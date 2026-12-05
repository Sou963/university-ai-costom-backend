const assert = require("node:assert/strict");
const { test, after } = require("node:test");

process.env.UNIVERSITY_API_BASE_URL = "https://admin.example.test";
process.env.NODE_ENV = "test";

const originalFetch = global.fetch;
const { getUniversityData } = require("../src/services/university.service");

after(() => {
  global.fetch = originalFetch;
});

test("university requests use only the authenticated user identity", async () => {
  let requestUrl;
  global.fetch = async (url) => {
    requestUrl = new URL(url);
    return {
      ok: true,
      json: async () => ({ results: [{ course: "CS101" }] }),
    };
  };

  const data = await getUniversityData("results", {
    id: "internal-user-id",
    universityStudentId: "verified-university-student-id",
    role: "student",
  });

  assert.equal(
    requestUrl.searchParams.get("studentId"),
    "verified-university-student-id"
  );
  assert.deepEqual(data.results, [{ course: "CS101" }]);
  assert.equal(data.available, true);
  assert.equal(data.demo, false);
});

test("does not send an internal user ID when no university ID is linked", async () => {
  let called = false;
  global.fetch = async () => {
    called = true;
    throw new Error("Should not call the external API.");
  };

  const data = await getUniversityData("results", {
    id: "internal-user-id",
    role: "student",
  });

  assert.equal(called, false);
  assert.equal(data.demo, true);
});
