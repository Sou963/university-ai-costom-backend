/**
 * Demo university data used when UNIVERSITY_API_BASE_URL is not configured.
 * In production the backend proxies authorized requests to the real
 * University Admin Panel using a server-side token — never the browser.
 */

const notices = [
  {
    id: "NTC-2026-101",
    title: "Spring 2026 Midterm Examination Schedule Published",
    category: "Examination",
    date: "2026-11-25",
    body: "The midterm examination schedule for Spring 2026 is now available. Students must check their individual seat plans before November 30. Exams begin December 6.",
    url: "/notices/midterm-spring-2026",
  },
  {
    id: "NTC-2026-102",
    title: "Course Registration (Spring 2026) Opens December 1",
    category: "Registration",
    date: "2026-11-22",
    body: "Advising week runs December 1–5. Students with a CGPA below 2.5 must meet their academic advisor before registering. Late registration ends December 12 with a fee.",
    url: "/notices/registration-spring-2026",
  },
  {
    id: "NTC-2026-103",
    title: "Library Extended Hours During Exams",
    category: "Campus",
    date: "2026-11-18",
    body: "The central library will stay open until 11:00 PM from December 6 to December 20. Group study rooms can be booked through the student portal.",
    url: "/notices/library-hours",
  },
];

const courses = [
  { code: "CSE 301", title: "Database Systems", credits: 3, instructor: "Dr. Rahman", schedule: "Sun, Tue 10:00–11:30", room: "Room 204" },
  { code: "CSE 302", title: "Operating Systems", credits: 3, instructor: "Dr. Sultana", schedule: "Mon, Wed 11:30–13:00", room: "Lab 3" },
  { code: "CSE 305", title: "Software Engineering", credits: 3, instructor: "Mr. Hasan", schedule: "Sun, Tue 14:00–15:30", room: "Room 311" },
  { code: "MAT 201", title: "Linear Algebra", credits: 3, instructor: "Dr. Karim", schedule: "Mon, Wed 09:00–10:30", room: "Room 108" },
];

const schedule = [
  { day: "Sunday", slots: [{ time: "10:00–11:30", course: "CSE 301", room: "Room 204" }, { time: "14:00–15:30", course: "CSE 305", room: "Room 311" }] },
  { day: "Monday", slots: [{ time: "09:00–10:30", course: "MAT 201", room: "Room 108" }, { time: "11:30–13:00", course: "CSE 302", room: "Lab 3" }] },
  { day: "Tuesday", slots: [{ time: "10:00–11:30", course: "CSE 301", room: "Room 204" }, { time: "14:00–15:30", course: "CSE 305", room: "Room 311" }] },
  { day: "Wednesday", slots: [{ time: "09:00–10:30", course: "MAT 201", room: "Room 108" }, { time: "11:30–13:00", course: "CSE 302", room: "Lab 3" }] },
];

const results = [
  { semester: "Fall 2025", courses: [
    { code: "CSE 201", title: "Data Structures", credits: 3, grade: "A", points: 4.0 },
    { code: "CSE 203", title: "Digital Logic", credits: 3, grade: "A-", points: 3.7 },
    { code: "MAT 101", title: "Calculus I", credits: 3, grade: "B+", points: 3.3 },
  ], gpa: 3.67, cgpa: 3.61 },
  { semester: "Spring 2025", courses: [
    { code: "CSE 101", title: "Programming Fundamentals", credits: 3, grade: "A", points: 4.0 },
    { code: "ENG 101", title: "English Composition", credits: 3, grade: "B", points: 3.0 },
  ], gpa: 3.5, cgpa: 3.55 },
];

function registrationInfo(studentId) {
  return {
    studentId,
    term: "Spring 2026",
    window: "December 1 – December 5, 2026",
    advised: true,
    maxCredits: 18,
    registeredCredits: 12,
    holds: [],
    steps: [
      "Clear any outstanding dues at the accounts office.",
      "Meet your academic advisor to approve course selections.",
      "Select courses in the student portal under 'Registration'.",
      "Confirm your seat plan and download the advising slip.",
    ],
  };
}

module.exports = { notices, courses, schedule, results, registrationInfo };
