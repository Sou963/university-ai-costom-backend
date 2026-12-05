require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");
const Setting = require("../models/Setting");
const Document = require("../models/Document");
const DocumentChunk = require("../models/DocumentChunk");
const bcrypt = require("bcryptjs");
const { indexDocument } = require("../services/rag.service");

const SAMPLE_HANDBOOK = `
University Student Handbook 2026

Grading policy: Letter grades A, A-, B+, B, B-, C+, C, D and F are used. A is 4.00 grade points, A- is 3.75, B+ is 3.50, B is 3.00, B- is 2.75, C+ is 2.50, C is 2.00, D is 1.00 and F is 0.00. A student must maintain a CGPA of at least 2.00 to remain in good standing. Probation applies below 2.00. To graduate, a student needs 130 credits and a minimum CGPA of 2.20.

Registration: Advising week is held before each semester. Students register through the student portal. A full-time load is 12 to 18 credits. Late registration is allowed for one week with a late fee. Adding or dropping courses is permitted until the end of the first week of classes. A course may be withdrawn until the tenth week and will appear as W on the transcript.

Attendance: Students must attend at least 75 percent of classes to sit for the final examination. Medical absences require a certificate submitted within seven days.

Examination: Midterm examinations are held in the eighth week. Final examinations are held after week fourteen. Rechecking of results must be requested within ten working days. A make-up examination requires approval from the department head and a valid reason such as illness or a family emergency.

Library: The central library is open from 8:00 AM to 9:00 PM on weekdays and 10:00 AM to 5:00 PM on weekends. During the examination period it stays open until 11:00 PM. Students may borrow up to four books for fourteen days. A late return fee of 20 taka per day applies.

Scholarships: Merit scholarships cover 25 to 100 percent of tuition for students with a CGPA above 3.50. Financial aid is available for students with demonstrated need. Applications open at the beginning of each semester and close on the fifteenth day.

Fees: Tuition is payable at the beginning of each semester. A late payment fee applies after the published deadline. Students with outstanding dues cannot register for the next semester or receive transcripts.

Support: The academic advising office is in Building A, Room 105. The IT help desk is in the library basement. Mental health counselling is available free of charge by appointment through the student affairs office.

Contact: Registrar office email registrar@university.edu, phone +880-2-555-0100. Examination controller exam@university.edu. Student affairs affairs@university.edu.
`;

const SAMPLE_CSE_GUIDE = `
Department of Computer Science and Engineering — Student Guide 2026

Program requirements: The BSc in CSE requires 130 credits. Core courses include Programming Fundamentals, Data Structures, Algorithms, Database Systems, Operating Systems, Computer Networks, Software Engineering and a final-year project. Students must complete at least 12 credits of electives.

Course sequence: In the third year, students normally take Database Systems (CSE 301), Operating Systems (CSE 302), Software Engineering (CSE 305) and Linear Algebra (MAT 201). Database Systems covers relational modelling, SQL, normalisation, transactions and indexing. The course has a theory component and a weekly lab.

Final-year project: Students form teams of two to three. A proposal must be approved by the project coordinator in the first two weeks. Progress is reviewed twice per semester. The final defence includes a demo, a report and a presentation. Plagiarism results in automatic failure.

Labs: The department has three labs with 40 workstations each. Lab access is available from 9:00 AM to 8:00 PM. Students must bring their student ID. Open-source software is preferred.

Internships: Students must complete a 6-week internship after the third year. The internship report is due at the start of the fourth year. The department maintains a list of partner companies.

Advisors: Each student is assigned an academic advisor at the start of the program. Advisors approve course selections and discuss academic progress. Students on probation must meet their advisor monthly.

Contact: Department office cse@university.edu, Building B, Room 210. Project coordinator project.cse@university.edu.
`;

async function seed() {
  await connectDB();

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@university.edu").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "Admin@12345";
  const adminName = process.env.SEED_ADMIN_NAME || "University Admin";

  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      name: adminName,
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 10),
      role: "admin",
    });
    console.log(`✅ Admin created: ${adminEmail}`);
  } else {
    console.log("ℹ️ Admin already exists:", adminEmail);
  }

  const studentEmail = "student@university.edu";
  let student = await User.findOne({ email: studentEmail });
  if (!student) {
    student = await User.create({
      name: "Demo Student",
      email: studentEmail,
      passwordHash: await bcrypt.hash("Student@12345", 10),
      role: "user",
    });
    console.log(`✅ Student created: ${studentEmail}`);
  } else {
    console.log("ℹ️ Student already exists:", studentEmail);
  }

  await Setting.findOneAndUpdate(
    { key: "global:defaultPersonality" },
    { value: JSON.stringify("Helpful, thoughtful and concise.") },
    { upsert: true }
  );
  await Setting.findOneAndUpdate(
    { key: "global:defaultSystemPrompt" },
    {
      value: JSON.stringify(
        "You are Nova, the University AI Assistant. Answer clearly and never invent university records."
      ),
    },
    { upsert: true }
  );
  await Setting.findOneAndUpdate(
    { key: "global:allowRegistrations" },
    { value: "true" },
    { upsert: true }
  );
  await Setting.findOneAndUpdate(
    { key: "global:maintenanceMode" },
    { value: "false" },
    { upsert: true }
  );
  await Setting.findOneAndUpdate(
    { key: "global:maxUploadMB" },
    { value: "15" },
    { upsert: true }
  );

  const universityDocs = [
    { name: "University Student Handbook 2026", text: SAMPLE_HANDBOOK },
    { name: "CSE Department Student Guide 2026", text: SAMPLE_CSE_GUIDE },
  ];

  for (const item of universityDocs) {
    let doc = await Document.findOne({ name: item.name, source: "university" });
    if (!doc) {
      doc = await Document.create({
        userId: admin._id.toString(),
        name: item.name,
        fileName: `${item.name.replace(/\s+/g, "-").toLowerCase()}.txt`,
        mimeType: "text/plain",
        fileSize: item.text.length,
        status: "processing",
        source: "university",
        ownerName: "University",
        isDemo: true,
      });
      const chunks = await indexDocument(doc._id.toString(), item.text);
      doc.status = "ready";
      doc.chunks = chunks;
      doc.pages = null;
      await doc.save();
      console.log(`✅ Indexed university document: ${item.name} (${chunks} chunks)`);
    } else {
      doc.isDemo = true;
      doc.pages = null;
      await doc.save();
      console.log("ℹ️ University document already indexed:", item.name);
    }
  }

  console.log("\n🎉 Seed complete.");
  console.log("Admin login   :", adminEmail, "/", adminPassword);
  console.log("Student login :", studentEmail, "/ Student@12345");
  await mongoose.disconnect();
}

seed().catch((error) => {
  console.error("❌ Seed failed:", error);
  process.exit(1);
});
