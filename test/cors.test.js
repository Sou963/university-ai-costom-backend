const assert = require("node:assert/strict");
const test = require("node:test");

process.env.CLIENT_ORIGIN = "http://localhost:3000";
const app = require("../server");

test("CORS allows the deployed and configured frontend origins", async () => {
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, () => resolve(listener));
  });

  try {
    const { port } = server.address();
    for (const origin of [
      "https://agent-university-project.vercel.app",
      "http://localhost:3000",
    ]) {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: origin },
      });

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), origin);
      assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
