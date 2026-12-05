const sample = require("../data/sampleUniversityData");

const BASE_URL = process.env.UNIVERSITY_API_BASE_URL || "";
const TOKEN = process.env.UNIVERSITY_API_TOKEN || "";
const TIMEOUT = parseInt(process.env.UNIVERSITY_API_TIMEOUT || "8000", 10);

/**
 * Call the University Admin Panel from the backend only.
 * The admin panel's own authentication is never bypassed: we forward a
 * server-side service token and never expose it to the browser.
 */
async function universityFetch(pathname, query = {}) {
  if (!BASE_URL) return null;

  const url = new URL(pathname, BASE_URL);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);

  try {
    const response = await fetch(url.toString(), {
      headers: {
        Accept: "application/json",
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`University API responded with ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Demo fallback keeps the assistant useful before the admin API is wired. */
function unavailableResult(type, message) {
  const emptyValues = {
    notices: [],
    courses: [],
    schedule: [],
    results: [],
    registration: null,
  };
  return {
    [type]: emptyValues[type],
    available: false,
    demo: false,
    message,
  };
}

function demoResult(type, user) {
  switch (type) {
    case "notices":
      return { notices: sample.notices, available: false, demo: true };
    case "courses":
      return { courses: sample.courses, available: false, demo: true };
    case "schedule":
      return { schedule: sample.schedule, available: false, demo: true };
    case "results":
      return { results: sample.results, available: false, demo: true };
    case "registration":
      return {
        registration: sample.registrationInfo(user.id),
        available: false,
        demo: true,
      };
    default:
      return { available: false, demo: true };
  }
}

/**
 * Get university data for the signed-in user.
 * The student identity always comes from the verified JWT, never query input.
 */
async function getUniversityData(type, user) {
  const endpoints = {
    notices: "/notices",
    courses: "/courses",
    schedule: "/schedules",
    results: "/results",
    registration: "/registration",
  };

  const pathname = endpoints[type];
  if (!pathname) throw Object.assign(new Error("Unknown university data type"), { statusCode: 400 });

  if (!BASE_URL && process.env.NODE_ENV === "production") {
    return unavailableResult(type, "University Admin Panel integration is not configured.");
  }

  const studentId =
    typeof user.universityStudentId === "string"
      ? user.universityStudentId.trim()
      : "";
  if (BASE_URL && !studentId) {
    if (process.env.NODE_ENV === "production") {
      return unavailableResult(
        type,
        "This account is not linked to a verified university student ID."
      );
    }
    return demoResult(type, user);
  }

  const params = {
    studentId,
    ...(type === "notices" ? { audience: user.role } : {}),
  };

  try {
    const live = await universityFetch(pathname, params);
    if (live) {
      return {
        ...live,
        available: true,
        demo: false,
        source: {
          type: "university-api",
          name: `University Admin Panel — ${type}`,
        },
      };
    }
  } catch (error) {
    console.warn(`University API unavailable for ${type}:`, error.message);
    if (process.env.NODE_ENV === "production") {
      return unavailableResult(type, "University Admin Panel is temporarily unavailable.");
    }
  }

  if (process.env.NODE_ENV === "production") {
    return unavailableResult(type, "University Admin Panel integration is not configured.");
  }
  return demoResult(type, user);
}

/** A compact snapshot injected into the AI system prompt. */
async function getUniversitySnapshot(user) {
  const [notices, courses, schedule, results, registration] = await Promise.all([
    getUniversityData("notices", user),
    getUniversityData("courses", user),
    getUniversityData("schedule", user),
    getUniversityData("results", user),
    getUniversityData("registration", user),
  ]);
  const records = { notices, courses, schedule, results, registration };
  const sources = Object.entries(records)
    .filter(([, result]) => result.available && result.source)
    .map(([type, result]) => ({
      sourceType: result.source.type,
      title: result.source.name,
      type,
    }));

  return {
    notices: notices.notices?.slice(0, 3) || [],
    courses: courses.courses || [],
    schedule: schedule.schedule || [],
    results: results.results || [],
    registration: registration.registration || null,
    available: Object.values(records).some((result) => result.available),
    demo: Object.values(records).some((result) => result.demo),
    sources,
  };
}

module.exports = { getUniversityData, getUniversitySnapshot, isConfigured: Boolean(BASE_URL) };
