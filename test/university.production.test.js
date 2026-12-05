const assert = require("node:assert/strict");
const { test } = require("node:test");

delete process.env.UNIVERSITY_API_BASE_URL;
process.env.NODE_ENV = "production";

const { getUniversitySnapshot } = require("../src/services/university.service");

test("production never substitutes development sample university records", async () => {
  const snapshot = await getUniversitySnapshot({ id: "student-id", role: "student" });

  assert.equal(snapshot.available, false);
  assert.equal(snapshot.demo, false);
  assert.deepEqual(snapshot.notices, []);
  assert.deepEqual(snapshot.courses, []);
  assert.deepEqual(snapshot.schedule, []);
  assert.deepEqual(snapshot.results, []);
  assert.equal(snapshot.registration, null);
});
