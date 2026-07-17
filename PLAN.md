# PLAN.md — แผนการพัฒนา ระบบบันทึกและประกาศผลการประเมินรายหน่วยการเรียนรู้

> เอกสารนี้เป็น**แผนงานเท่านั้น ไม่มีโค้ด** ตามข้อกำหนดขั้นตอนนี้
> อ้างอิงคู่กับ [ARCHITECTURE.md](ARCHITECTURE.md) และ [SCHEMA.md](SCHEMA.md)

---

## 0. สมมติฐานที่ใช้ในการวางแผน (โปรดยืนยัน/แก้ไขก่อนอนุมัติแผน)

### ยืนยันแล้วจากคำถามชี้แจง
| หัวข้อ | การตัดสินใจ |
|---|---|
| Mermaid diagrams (workflow / state machine) | ผู้วางแผน (Claude) ร่างขึ้นเองจากกติกาที่ให้มา — ดูที่ [ARCHITECTURE.md § Workflow](ARCHITECTURE.md#workflow-หลัก-mermaid-flowchart) และ [SCHEMA.md § State Machine](SCHEMA.md#state-machine-ของผลประเมิน) แล้วโปรดตรวจทาน |
| การล็อกอินของ Student | รหัสนักเรียน (studentCode) + รหัสผ่านที่ Staff/Admin ตั้งให้ครั้งแรก ไม่ใช้อีเมลส่วนตัว, ไม่มี self-service password reset สำหรับ Student |
| ขนาดระบบ | นักเรียน < 500 คนทั้งโรงเรียน → Firebase Spark plan (free tier) เพียงพอตลอดทุก Phase โดยไม่ต้องอัปเกรดเป็น Blaze |
| ขอบเขตรายงาน PDF | ต้องรองรับทั้ง (ก) รายงานรายหน่วยการเรียนรู้ และ (ข) รายงานสรุปท้ายภาคเรียนรวมทุกวิชา — กระทบ [SCHEMA.md](SCHEMA.md) และ Phase 9 โดยตรง |

### สมมติฐานเพิ่มเติมที่ยังไม่ได้ถาม (ใช้ค่า default ที่ปลอดภัยที่สุด — เปลี่ยนได้ก่อนเริ่ม Phase 1)
| หัวข้อ | ค่า default ที่ใช้วางแผน | เหตุผล / ผลกระทบถ้าเปลี่ยน |
|---|---|---|
| 1 บัญชี = 1 บทบาท | ผู้ใช้ 1 คน มีได้เพียง 1 role (admin/staff/teacher/student) ต่อ Custom Claims | ถ้าต้องการ multi-role (เช่น ครูที่เป็น Staff ด้วย) ต้องออกแบบ claims เป็น array และปรับ Security Rules ทุกจุดที่เช็ค `role()` |
| Google Workspace for Education | สมมติว่าโรงเรียน**มี** โดเมน Google Workspace ผูกกับบัญชี Admin ที่รัน GAS (มีผลต่อโควตา MailApp: 1,500 อีเมล/วัน แทน 100 อีเมล/วันของ Gmail ทั่วไป) | ถ้าไม่มี Workspace ต้องลดความถี่การแจ้งเตือนอีเมลหรือใช้บริการอีเมลอื่น |
| Firebase Storage | ใช้เก็บโลโก้โรงเรียน/asset สแตติกเท่านั้น (อยู่ใน Spark free tier 5GB/1GB-day) แม้ไม่ได้ระบุใน Tech Stack เดิม | ถ้าไม่อนุญาตใช้ Storage จะต้องฝากไฟล์ผ่าน Google Drive + GAS แทน |
| Custom domain | ไม่ผูก custom domain ในเฟสแรก ใช้ `<project-id>.web.app` ของ Firebase Hosting ไปก่อน | เพิ่ม/ลดได้ทีหลังไม่กระทบสถาปัตยกรรม |
| ข้อมูลเดิม (migration) | ไม่มีระบบเดิมต้อง migrate เข้ามา เริ่มจากศูนย์ (Staff คีย์/นำเข้าใหม่ทั้งหมด) | ถ้ามีระบบเดิม ต้องเพิ่ม Phase Data Migration แยก |
| อุปกรณ์ที่ใช้งาน | Responsive web (Tailwind) รองรับทั้ง desktop และ mobile browser ไม่ทำ native app | — |

**⚠️ ยังไม่ล็อก:** ข้อ 0 นี้ถือเป็น "รายการที่ต้องอนุมัติ" คู่กับแผนทั้งหมด — ถ้าข้อใดไม่ตรงกับความจริง โปรดแจ้งก่อนเริ่ม Phase 1 มิฉะนั้นจะยึดค่า default ข้างต้น

---

## 1. ภาพรวม Phase และ Dependency

```
Phase 1 Setup
   └─▶ Phase 2 Auth + Roles
          └─▶ Phase 3 Admin Config
                 └─▶ Phase 4 Staff Data
                        └─▶ Phase 5 Teacher Assessment
                               └─▶ Phase 6 Review Workflow
                                      └─▶ Phase 7 Publish
                                             ├─▶ Phase 8 Student View
                                             └─▶ Phase 9 PDF Report
   Phase 10 Audit Log        (เขียนคู่ขนานตั้งแต่ Phase 6, สรุป UI ท้ายสุด)
   Phase 11 Notifications    (ขนานกับ Phase 7–9, ต้องมี Phase 3 calendar ก่อน)
   Phase 12 QA / Rules Test  (รันต่อเนื่องหลังทุก Phase ที่แตะ Security Rules)
   Phase 13 Deployment       (ปิดท้ายทุก Phase)
```

Dependency สำคัญ: **Security Rules ต้องอัปเดตพร้อมทุก Phase ที่เพิ่ม collection ใหม่** — ไม่ใช่งานท้ายสุด แต่เป็นงานย่อยในทุก Phase (ระบุไว้ใน DoD แต่ละ Phase)

---

## Phase 1 — Setup

**เป้าหมาย:** โครงสร้างโปรเจกต์, Firebase project (dev/prod), GAS project, Hosting scaffold พร้อม deploy pipeline ว่างเปล่าได้จริง

**งานย่อย**
- สร้าง Firebase project แยก `report-grade-dev` และ `report-grade-prod` (Spark plan ทั้งคู่)
- เปิดใช้งาน Firebase Authentication, Cloud Firestore, Firebase Hosting, Firebase Storage
- Init repo ตามโครงสร้างใน [ARCHITECTURE.md § โครงสร้างโฟลเดอร์](ARCHITECTURE.md#โครงสร้างโฟลเดอร์โปรเจกต์)
- ตั้งค่า `firebase.json`, `.firebaserc` (alias dev/prod), `firestore.rules` (default deny), `firestore.indexes.json` (ว่าง), `storage.rules` (default deny)
- สร้าง Tailwind CSS build pipeline (input → output CSS) และโหลด SweetAlert2 (CDN หรือ vendor local ตามนโยบายความเป็นส่วนตัว)
- สร้าง Google Apps Script project ผูกกับ Google Cloud project เดียวกับ Firebase (มาตรฐาน Apps Script standalone + `clasp` สำหรับ push โค้ดจาก repo)
- สร้าง Service Account สำหรับ GAS → Firebase REST (ดาวน์โหลด key JSON, เก็บใน `PropertiesService`, **ห้าม commit ลง repo**)
- หน้า placeholder `index.html` ที่ deploy ผ่าน Firebase Hosting ได้จริง (สวัสดี + เช็คว่า Firebase SDK เชื่อมต่อสำเร็จ)

**ไฟล์ที่จะสร้าง**
- `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json`, `storage.rules`
- `public/index.html`, `public/shared/js/firebase-config.js`
- `apps-script/appsscript.json`, `apps-script/.clasp.json`, `apps-script/src/Code.gs`
- `scripts/deploy.sh`
- `.gitignore` (กัน service-account key, node_modules, build output)

**สถานะล่าสุด (อัปเดต 2026-07-17)**
- [x] สร้าง scaffold ฝั่ง repo ครบสำหรับ Firebase Hosting, Firestore/Storage Rules, Tailwind build pipeline และ Apps Script เริ่มต้น
- [x] สร้างหน้า placeholder ภาษาไทยแบบ responsive พร้อม SweetAlert2 และจุดตรวจ Firebase SDK เบื้องต้น
- [x] สร้าง GAS helper สำหรับอ่าน Script Properties และทดสอบ Firestore REST ผ่าน service account
- [x] ตรวจ local แล้วว่า `npm install`, `npm run build:css` และ `bash -n scripts/deploy.sh` ผ่าน
- [ ] ยังต้องสร้าง Firebase project จริง, เปิด service, ตั้งค่า Script Properties/`scriptId`, และรัน deploy/manual verification บน environment จริง

**Definition of Done**
- [ ] `firebase deploy --only hosting` สำเร็จ เห็นหน้า placeholder บน `*.web.app`
- [ ] `firebase deploy --only firestore:rules` สำเร็จด้วย rule default-deny-all
- [ ] `clasp push` ส่งโค้ด GAS ขึ้น Apps Script project ได้
- [ ] GAS เรียก Firestore REST ด้วย Service Account แล้วได้ HTTP 200 (ทดสอบ read collection ว่าง)
- [ ] Environment dev/prod แยกกันจริง ไม่ปนข้อมูล

**Dependency:** ไม่มี (จุดเริ่มต้น)

---

## Phase 2 — Auth + Roles

**เป้าหมาย:** ระบบ login 4 บทบาท พร้อม Custom Claims บังคับสิทธิ์ได้จริงทั้ง client และ rules

**งานย่อย**
- ออกแบบ collection `users/{uid}` (mirror ของ Auth user สำหรับแสดงผล UI เท่านั้น ไม่ใช่แหล่งความจริงของสิทธิ์)
- Custom Claims คือแหล่งความจริงของสิทธิ์ (`role: admin|staff|teacher|student`) — ตั้งค่าโดย GAS ผ่าน Identity Toolkit REST (`accounts:update` + `customAttributes`)
- หน้า Login (`public/index.html`) — Firebase Auth Email/Password, redirect ตาม role หลัง login
- กลไก "บังคับ refresh ID token" หลัง Admin เปลี่ยน role (`getIdToken(true)` + แจ้งเตือนให้ผู้ใช้ login ใหม่ถ้าจำเป็น) — ดูความเสี่ยงข้อ 2 ใน [ARCHITECTURE.md § ความเสี่ยง]
- Route guard ฝั่ง client: แต่ละหน้าเช็ค custom claim ก่อน render, redirect ถ้าไม่ตรง role
- Firestore Security Rules: helper functions `isSignedIn()`, `role()`, `isAdmin()`, `isStaff()`, `isTeacher()`, `isStudent()` (ตาม [SCHEMA.md § Security Rules](SCHEMA.md#security-rules-pseudocode))
- Flow "ลืมรหัสผ่าน" สำหรับ Admin/Staff/Teacher (มีอีเมลจริง ใช้ Firebase Auth password reset email มาตรฐาน) — **Student ไม่มี flow นี้** ต้องให้ Staff/Admin กด "รีเซ็ตรหัสผ่านนักเรียน" แทน (เขียนผ่าน GAS Identity Toolkit REST)

**ไฟล์ที่จะสร้าง**
- `public/index.html` (login form), `public/shared/js/auth.js`
- `public/shared/js/route-guard.js`
- `apps-script/src/Auth/FirebaseAuthClient.gs` (wrapper accounts:update / accounts:lookup / accounts:sendOobCode)
- อัปเดต `firestore.rules` เพิ่มกฎ collection `users`

**Definition of Done**
- [ ] Login ได้ทั้ง 4 บทบาท และถูก redirect ไปหน้า dashboard ของตนเองถูกต้อง
- [ ] เข้าหน้า/อ่านข้อมูลที่ไม่ใช่ role ตนเอง ถูกบล็อกทั้ง UI และ Security Rules (ทดสอบผ่าน Firestore Emulator)
- [ ] Admin เปลี่ยน role ผู้ใช้แล้วมีผลจริงภายในเวลาที่ยอมรับได้ (บันทึกพฤติกรรม token refresh ไว้ใน doc)
- [ ] Staff/Admin/Teacher reset รหัสผ่านตนเองผ่านอีเมลได้; Staff/Admin reset รหัสผ่าน Student แทนได้

**Dependency:** Phase 1

---

## Phase 3 — Admin Config

**เป้าหมาย:** ทุกค่าตั้งต้นของระบบ (โรงเรียน, ปีการศึกษา, ปฏิทิน, กลุ่มระดับ, รายวิชา, เกณฑ์คุณภาพ, นโยบายรหัสผ่าน, รูปแบบ PDF) อยู่ใน Firestore ไม่ hardcode

**งานย่อย**
- CRUD `config/school` (ชื่อ, โลโก้ผ่าน Firebase Storage, ที่อยู่, ผอ., หัวรายงาน)
- CRUD `schoolYears/{yearId}` และ subcollection `semesters/{semesterId}` (วันเปิด-ปิดกรอก, วันตรวจ, วันประกาศ)
- CRUD `gradeBands` (ประถมต้น/ประถมปลาย) และ `grades` (ชั้น ป.1–ป.6 ผูกกับ band)
- CRUD `classrooms` เปล่า (ห้องต่อชั้น) — ข้อมูลนักเรียนจริงอยู่ Phase 4
- CRUD `subjects` ผูกกับ `gradeBands` (เพิ่ม/ลดวิชาได้ตามที่ระบุ เช่น ประถมปลายเพิ่มอังกฤษ/สังคม)
- CRUD `qualityLevels` (4 ระดับ + คำอธิบาย + ลำดับ, ป้องกันลบถ้ามี assessment อ้างอิงอยู่)
- CRUD `config/passwordPolicy` (ความยาวขั้นต่ำ, ใช้บังคับตอนตั้ง/รีเซ็ตรหัสผ่าน)
- CRUD `config/pdfTemplate` (Google Docs template ID ต่อประเภทรายงาน: รายหน่วย / สรุปภาคเรียน)
- หน้าจอ: "จัดการปี–ภาคเรียน–รอบประกาศ", "รายวิชา–หน่วยการเรียนรู้" (ส่วน config วิชา/เกณฑ์), "ผู้ใช้และสิทธิ์" (จัดการ user+role)

**ไฟล์ที่จะสร้าง**
- `public/admin/school-config.html`, `public/admin/school-years.html`, `public/admin/subjects.html`, `public/admin/quality-levels.html`, `public/admin/users.html`
- `public/shared/js/api/config.js`, `.../schoolYears.js`, `.../subjects.js`, `.../qualityLevels.js`
- อัปเดต `firestore.rules` เพิ่มกฎ `config/*`, `schoolYears`, `semesters`, `gradeBands`, `grades`, `subjects`, `qualityLevels`

**Definition of Done**
- [ ] Admin สร้างปีการศึกษา/ภาคเรียนใหม่พร้อมปฏิทิน ครบทุก field ที่ระบุใน spec
- [ ] Admin เพิ่ม/ลดรายวิชาตาม gradeBand ได้โดยไม่ต้องแก้โค้ด
- [ ] Staff/Teacher/Student เปิดหน้าเดียวกันได้เฉพาะโหมด "ดู" (ปุ่มแก้ไขถูกซ่อน **และ** Rules ปฏิเสธ write)
- [ ] ลบ qualityLevel ที่มี assessment อ้างอิงอยู่ถูกบล็อก พร้อมข้อความแจ้งเตือน (SweetAlert2)

**Dependency:** Phase 2

---

## Phase 4 — Staff Data

**เป้าหมาย:** ข้อมูลบุคลากร นักเรียน ห้องเรียน การมอบหมายงาน และหน่วยการเรียนรู้ (draft) พร้อมใช้งานจริง

**งานย่อย**
- CRUD `students` + subcollection `enrollments` (ลงทะเบียนรายภาคเรียน: ห้อง, เลขที่, สถานะ)
- นำเข้านักเรียนจำนวนมากจาก Google Sheets ผ่าน GAS (`Import/SheetsImport.gs`) → เขียนลง Firestore ผ่าน REST ด้วย service account (bulk, ใช้ batched writes ≤500 docs/batch)
- รายการตรวจคุณภาพข้อมูล (ซ้ำ/ขาด): query หา studentCode ซ้ำ, ห้อง/ชั้นไม่ตรง gradeBand, ฟิลด์บังคับว่าง
- CRUD `staff` (บุคลากรครู) + ผูก `authUid` เข้ากับบัญชี Auth ที่สร้างใน Phase 2
- CRUD `teachingAssignments` (ครู–วิชา–ห้อง–ภาคเรียน) และกำหนด "ครูประจำชั้น" (`classrooms.homeroomTeacherId`)
- CRUD `learningUnits` โหมด "เสนอ" (staff/teacher เสนอ, สถานะ `proposed`) — การอนุมัติ (`approved`) เป็นสิทธิ์ Admin (ทำ endpoint ไว้ในหน้านี้ แต่ปุ่ม "อนุมัติ" โชว์เฉพาะ Admin)
- Dashboard "สถานะติดตามงานรายห้อง" (นับจำนวนนักเรียน/หน่วยที่พร้อมกรอกผลต่อห้อง) — ใช้ Firestore aggregation query (`count()`)

**ไฟล์ที่จะสร้าง**
- `public/admin/students-classes.html` (ใช้ร่วมกันระหว่าง Admin/Staff ต่างสิทธิ์)
- `public/staff/import.html`, `public/staff/data-quality.html`, `public/staff/teacher-assignments.html`, `public/staff/learning-units.html`
- `apps-script/src/Import/SheetsImport.gs`
- `public/shared/js/api/students.js`, `.../teachingAssignments.js`, `.../learningUnits.js`
- อัปเดต `firestore.rules` เพิ่มกฎ `students`, `enrollments`, `staff`, `teachingAssignments`, `learningUnits`

**Definition of Done**
- [ ] นำเข้านักเรียน 1 ห้อง (≈30–40 แถว) จาก Sheets สำเร็จภายใน 1 การรัน ไม่เกิน GAS 6 นาที
- [ ] รายการตรวจคุณภาพข้อมูลแสดงรายการซ้ำ/ขาดจริงจากข้อมูลทดสอบที่จงใจใส่ผิด
- [ ] มอบหมายครู 1 คนสอนได้หลายวิชา/หลายห้อง และ query "งานของฉัน" ที่ฝั่ง Teacher เห็นถูกต้อง
- [ ] Teacher เสนอหน่วยการเรียนรู้ได้ แต่ **ไม่สามารถ** เปลี่ยนสถานะเป็น `approved` เอง (ทดสอบผ่าน Rules)

**Dependency:** Phase 3

---

## Phase 5 — Teacher Assessment

**เป้าหมาย:** ครูกรอกแบบบันทึกผลรายหน่วยต่อรายนักเรียนได้ครบทุกช่อง บังคับช่วงเวลาตามปฏิทิน และ submit เข้าสถานะ `Submitted`

**งานย่อย**
- แบบฟอร์มกรอกผล ครบทุกช่อง: นักเรียน✓, หน่วยการเรียนรู้✓, รายละเอียดผลการเรียนรู้✓, ระดับคุณภาพ✓, หลักฐาน/พฤติกรรม, ข้อเสนอแนะรายหน่วย, ข้อเสนอแนะถึงผู้ปกครอง✓, จุดเด่น, ประเด็นควรพัฒนา, แผนส่งเสริม
- หมายเหตุภายใน → เขียนลง subcollection แยก `assessments/{id}/internalNotes/{noteId}` (ไม่ใช่ field เดียวกับเอกสารหลัก) เพื่อให้ Security Rules กันไม่ให้หลุดถึง Student ได้เด็ดขาด (Non-negotiable #3)
- บังคับช่วงเวลากรอกจากปฏิทิน (`semesters.entryPeriod`) ทั้ง UI (ปิดปุ่มกรอกนอกช่วง) **และ** Rules (`isWithinEntryPeriod()`)
- Checkbox "ยืนยันความถูกต้องก่อนส่ง" เป็นเงื่อนไขบังคับก่อน transition `Draft → Submitted`
- Autosave ระหว่างกรอก (debounce write เป็น `Draft`) เพื่อกันข้อมูลหายจากเน็ตหลุด/browser ปิด
- หน้า "งานของฉัน" แสดงรายชื่อนักเรียน × หน่วยการเรียนรู้ ที่ต้องกรอก พร้อมสถานะปัจจุบัน

**ไฟล์ที่จะสร้าง**
- `public/teacher/assessment-form.html`, `public/teacher/my-tasks.html`
- `public/shared/js/api/assessments.js`, `.../internalNotes.js`
- อัปเดต `firestore.rules` เพิ่มกฎ `assessments`, `assessments/{id}/internalNotes`

**Definition of Done**
- [ ] ครูกรอกครบทุกช่องบังคับแล้ว submit สำเร็จ, สถานะเปลี่ยนเป็น `Submitted` พร้อม `submittedAt`
- [ ] กรอกนอกช่วงเวลาตามปฏิทินถูกบล็อกทั้ง UI และ Rules (ทดสอบเปลี่ยนวันที่ระบบ/mock เวลาใน emulator)
- [ ] ครู B ไม่สามารถอ่าน/แก้ assessment ของครู A ได้ (ทดสอบผ่าน Rules)
- [ ] หมายเหตุภายในไม่ปรากฏใน network response ใด ๆ ที่ฝั่ง Student เรียกได้ (ทดสอบด้วย Rules unit test + manual)
- [ ] Autosave กู้คืนข้อมูล draft ได้หลัง refresh หน้า

**Dependency:** Phase 4

---

## Phase 6 — Review Workflow

**เป้าหมาย:** Staff ตรวจสอบความครบถ้วน, ส่งกลับ/ยืนยันผ่าน, ทุก transition เขียน Audit Log

**งานย่อย**
- หน้า "ตรวจสอบ–ส่งกลับ" สำหรับ Staff: list `Submitted` ทั้งหมด กรองตามห้อง/วิชา/ครู, ปุ่ม "ส่งกลับ" (ต้องกรอกเหตุผล) และ "ยืนยันผ่าน" (`Verified`)
- Audit Log write อัตโนมัติทุกครั้งที่ status เปลี่ยน (`auditLogs` — ใคร/action/from/to/เหตุผล/เวลา) ทำเป็น shared helper ที่ทุก transition endpoint เรียกใช้ร่วมกัน ไม่ผูกกับหน้าใดหน้าหนึ่ง
- Admin มุมมอง "ดูผลก่อนประกาศ" (read-only ทุกห้อง/ทุกวิชา) แยกจากหน้า Staff แต่ใช้ query module เดียวกัน
- การแจ้งเตือนครูเมื่อถูกส่งกลับ (in-app + คิวสำหรับ Phase 11 ส่งอีเมล)

**ไฟล์ที่จะสร้าง**
- `public/staff/review.html`
- `public/shared/js/api/auditLog.js` (helper `logTransition()`)
- อัปเดต `firestore.rules` เพิ่มกฎ `auditLogs` (write ผ่าน backend logic เท่านั้น, ไม่ยอมให้ client เขียนตรง — ดู [SCHEMA.md])

**Definition of Done**
- [ ] Staff ส่งกลับ/ยืนยันผ่านได้ครบ และ Teacher เห็นสถานะ/เหตุผลที่ถูกส่งกลับทันที
- [ ] ทุก transition (Submitted→Returned, Submitted→Verified) มี audit log record ตรงกับ actor จริง ตรวจสอบย้อนหลังได้
- [ ] Staff ไม่สามารถเปลี่ยนสถานะข้ามขั้น (เช่น ยิงตรงไป `Published`) — บล็อกทั้ง UI และ Rules
- [ ] Admin เห็นภาพรวมทุกห้อง/วิชาแบบ read-only ไม่มีปุ่มแก้ไขในหน้านี้

**Dependency:** Phase 5

---

## Phase 7 — Publish

**เป้าหมาย:** Admin ตรวจความพร้อม แล้วประกาศผลเป็นชุด (batch) ตามปฏิทิน, รองรับ reopen/archive อย่างมีการควบคุม

**งานย่อย**
- หน้า "ตรวจความพร้อมก่อนประกาศ": aggregation (`count()`) แสดงจำนวน assessment แยกตามสถานะ ต่อห้อง/วิชา ทั้งภาคเรียน, ไฮไลต์ห้อง/วิชาที่ยังไม่ `Verified` ครบ
- ปุ่ม "ประกาศผล" (`Verified → Published`) เป็น batch write (Firestore batched writes, ≤500 docs/batch, วนหลายรอบถ้าเกิน) ครอบคลุมทั้งภาคเรียนหรือเลือกเฉพาะห้อง/วิชา
- Denormalize flag `visibleToStudents` บน `learningUnits` (และ/หรือ field รวมบน `semesters`) เมื่อ publish เพื่อให้ Student เห็นชื่อ/รายละเอียดหน่วยการเรียนรู้ที่เกี่ยวข้องได้โดยไม่ต้อง query ข้ามสิทธิ์
- ปุ่ม "เปิดแก้ไข" (`Published → Reopened`) **บังคับกรอกเหตุผล** ก่อนบันทึก แล้ว flow กลับไป `Draft` ให้ครูแก้ไขใหม่
- ปุ่ม "เก็บเข้าคลัง" (`Published → Archived`) เมื่อปิดภาคเรียน/ปีการศึกษา
- GAS time-driven trigger เช็ควันประกาศจากปฏิทิน (`semesters.publishDate`) เพื่อเตือน Admin (ไม่ auto-publish เอง เพราะต้องมีคนตรวจความพร้อมก่อนเสมอ — ดูเหตุผลใน [SCHEMA.md § State Machine])

**ไฟล์ที่จะสร้าง**
- `public/admin/readiness-check.html`, `public/admin/publish.html`
- `public/shared/js/api/publish.js` (batch transition helper)
- `apps-script/src/Triggers/PublishReminder.gs`
- อัปเดต `firestore.rules` เพิ่มกฎ transition `Verified→Published`, `Published→Reopened`, `Published→Archived` เฉพาะ Admin

**Definition of Done**
- [ ] Publish ทั้งภาคเรียน (สมมติ ~450 assessment records สำหรับโรงเรียน <500 คน) เสร็จภายในเวลาที่ยอมรับได้ ไม่ชน batch limit
- [ ] Reopen ที่ไม่กรอกเหตุผลถูกบล็อกทั้ง UI และ Rules
- [ ] หลัง publish, Student เห็นเฉพาะผลของตนเอง และเห็นชื่อหน่วยการเรียนรู้ที่เกี่ยวข้องถูกต้อง
- [ ] Reopen แล้วกลับไปแก้ไขจนถึง publish ใหม่ได้ครบ loop โดยไม่ทิ้งข้อมูลเดิม (audit log เห็น timeline เต็ม)

**Dependency:** Phase 6

---

## Phase 8 — Student View

**เป้าหมาย:** นักเรียนดูผลตนเองได้เมื่อประกาศแล้วเท่านั้น ปลอดภัยจากข้อมูลภายใน

**งานย่อย**
- Dashboard นักเรียน: รายการหน่วยการเรียนรู้ที่ประกาศแล้ว × สถานะ (Published/Archived เท่านั้น) พร้อมระดับคุณภาพและข้อเสนอแนะถึงผู้ปกครอง
- ซ่อนฟิลด์ที่ไม่ควรเห็น (หมายเหตุภายใน — ไม่ query subcollection นั้นเลยฝั่ง client, ไม่ใช่แค่ซ่อนด้วย CSS)
- Empty state ที่เหมาะสมก่อนมีการประกาศผลใด ๆ (SweetAlert2 หรือ inline message ไม่ error)

**ไฟล์ที่จะสร้าง**
- `public/student/dashboard.html`
- `public/shared/js/api/studentView.js`

**Definition of Done**
- [ ] Student เห็นเฉพาะของตนเอง, เฉพาะสถานะ Published/Archived
- [ ] พยายาม query `internalNotes` subcollection ตรง ๆ จาก client ถูก Rules ปฏิเสธ (ทดสอบยิง request ตรงผ่าน emulator)
- [ ] พยายามอ่าน assessment ของนักเรียนคนอื่นด้วย doc id ที่เดา/คัดลอกมา ถูกปฏิเสธ

**Dependency:** Phase 7

---

## Phase 9 — PDF Report

**เป้าหมาย:** พิมพ์/ดาวน์โหลดรายงานผลภาษาไทย (ฟอนต์ Sarabun) ได้ทั้งระดับหน่วยและระดับภาคเรียน ตามสิทธิ์แต่ละบทบาท

**งานย่อย**
- Google Docs template 2 แบบ: รายหน่วย, สรุปภาคเรียน (มี placeholder ผูกกับฟิลด์ assessment/student/school config)
- GAS Web App endpoint รับคำขอสร้าง PDF พร้อม Firebase ID token ของผู้เรียก → ตรวจสอบสิทธิ์โดยยิง Firestore REST **ด้วย ID token เดียวกัน** (ให้ Security Rules เป็นคนตัดสิน ไม่ใช่ logic ซ้ำใน GAS) → merge ข้อมูลลง Docs template สำเนา → export เป็น PDF → คืนลิงก์ดาวน์โหลด (Drive แชร์แบบจำกัดสิทธิ์ หรือ stream กลับ)
- โหมด batch (Admin/Staff เรียกพิมพ์หลายคนพร้อมกัน เช่น ทั้งห้อง): ใช้คิวงาน `pdfJobs/{jobId}` ใน Firestore + time-driven trigger ประมวลผลทีละชุด (กันชน GAS 6-นาที/รัน)
- บันทึกประวัติการพิมพ์/ดาวน์โหลด (ใครพิมพ์ ของใคร เมื่อไร) ต่อยอดเข้ากับ Audit Log (Phase 10)

**ไฟล์ที่จะสร้าง**
- `apps-script/src/Pdf/ReportGenerator.gs`, `apps-script/src/Pdf/PdfJobQueue.gs`
- `public/shared/js/api/pdfReport.js`
- อัปเดต `firestore.rules` เพิ่มกฎ `pdfJobs` (สร้างได้เฉพาะผู้มีสิทธิ์อ่าน assessment เป้าหมาย)
- `config/pdfTemplate` ใช้ต่อจาก Phase 3

**Definition of Done**
- [ ] พิมพ์ PDF รายหน่วยของ 1 นักเรียนได้ ฟอนต์ Sarabun แสดงถูกต้อง ไม่มีตัวอักษรเพี้ยน/ตัดคำผิด
- [ ] พิมพ์ PDF สรุปภาคเรียนของ 1 นักเรียนได้ ครบทุกวิชา/ทุกหน่วยที่ Published
- [ ] Batch พิมพ์ทั้งห้อง (~30–40 คน) เสร็จผ่านคิวโดยไม่ timeout และไฟล์ครบทุกคน
- [ ] ผู้ไม่มีสิทธิ์ (เช่น Teacher เรียกพิมพ์ของนักเรียนที่ไม่ใช่งานตนเอง) ถูกปฏิเสธจาก GAS endpoint (เพราะ Rules ปฏิเสธการอ่านต้นทาง)

**Dependency:** Phase 7, Phase 8

---

## Phase 10 — Audit Log

**เป้าหมาย:** หน้าจอดูประวัติการแก้ไขครบ ตามสิทธิ์การมองเห็นแต่ละบทบาท (งานเขียน log ทำคู่ขนานตั้งแต่ Phase 6 แล้ว เฟสนี้คือ UI + query สรุป)

**งานย่อย**
- หน้า "ประวัติการแก้ไข": Admin เห็นทั้งหมด, Staff เห็นทั้งหมด (ดูอย่างเดียว), Teacher เห็นเฉพาะรายการที่ตนเองเป็น actor หรือเป็นเจ้าของ assessment, Student ไม่มีสิทธิ์เข้าหน้านี้
- ตัวกรอง: ตามช่วงเวลา, ตาม entity (assessment/user/config), ตามผู้กระทำ
- แสดงรายละเอียด before/after status + เหตุผล (สำคัญมากสำหรับ Reopen/Return)

**ไฟล์ที่จะสร้าง**
- `public/admin/audit-log.html` (ใช้ร่วม Staff/Teacher ต่างสิทธิ์ query)
- `public/shared/js/api/auditLog.js` (ต่อยอดจาก Phase 6)

**Definition of Done**
- [ ] แต่ละบทบาทเห็นเฉพาะขอบเขตที่ตารางสิทธิ์กำหนดไว้ (ทดสอบครบ 4 บทบาท)
- [ ] ค้นหา/กรองประวัติของ assessment 1 รายการ เห็น timeline ครบทุก transition ตั้งแต่ Draft จนถึงปัจจุบัน

**Dependency:** Phase 6 (log เริ่มมีข้อมูลจริง), แสดงผลได้เต็มรูปแบบหลัง Phase 7

---

## Phase 11 — Notifications & Triggers (เพิ่มเติมจาก 10 Phase ที่ระบุ)

**เป้าหมาย:** อีเมลแจ้งเตือนอัตโนมัติตามปฏิทิน ผ่าน GAS MailApp + Time-driven Trigger

**งานย่อย**
- Trigger เตือนครูก่อนปิดช่วงกรอก (เช่น 3 วันก่อน `entryPeriod.end`)
- Trigger เตือน Staff เมื่อมีรายการค้างตรวจนาน
- อีเมลแจ้งผู้ปกครอง/นักเรียนเมื่อประกาศผล (เฉพาะกรณีมีอีเมลผู้ปกครองในระบบ)
- จัดการโควตา MailApp (นับจำนวนที่ส่งต่อวันใน Script Properties กันเกิน quota)

**ไฟล์ที่จะสร้าง**
- `apps-script/src/Mail/Notifications.gs`, `apps-script/src/Triggers/TimeDrivenTriggers.gs`

**Definition of Done**
- [ ] อีเมลเตือนครูส่งถูกคนถูกเวลาตามปฏิทินจริง (ทดสอบด้วยปฏิทิน mock ระยะสั้น)
- [ ] ระบบไม่ส่งอีเมลเกินโควตาต่อวัน (มี fallback เข้าคิววันถัดไปถ้าเกิน)

**Dependency:** Phase 3 (ปฏิทิน), Phase 6–7 (เหตุการณ์ที่ทริกเกอร์อีเมล)

---

## Phase 12 — Security Rules Testing & QA (เพิ่มเติม)

**เป้าหมาย:** พิสูจน์ว่า Security Rules บังคับสิทธิ์ตรงตามตารางสิทธิ์ทุกแถว ไม่ใช่แค่ซ่อน UI (Non-negotiable #1)

**งานย่อย**
- เขียน Firestore Rules Unit Tests (`@firebase/rules-unit-testing`) ครอบคลุมทุกแถวของตารางสิทธิ์ × ทุก state transition
- Manual QA รายบทบาท: login จริงแต่ละ role แล้วไล่ทุกหน้าจอ 12 หน้า
- ทดสอบ edge case: กรอกนอกช่วงเวลา, ยิง API ตรงข้าม UI, แก้ไข localStorage/claims ปลอม

**ไฟล์ที่จะสร้าง**
- `tests/rules/*.spec.js` (จัดกลุ่มตาม collection)
- `tests/qa-checklist.md`

**Definition of Done**
- [ ] Rules unit tests ครบทุกแถวตารางสิทธิ์ (14 แถว) และผ่าน 100%
- [ ] ไม่พบช่องโหว่ที่ UI บล็อกได้แต่ Rules ไม่บล็อก (และกลับกัน)

**Dependency:** ทุก Phase ที่แตะ Security Rules (2–10)

---

## Phase 13 — Deployment & Go-live (เพิ่มเติม)

**งานย่อย**
- Deploy prod: Hosting + Rules + Indexes + GAS (แยก deployment version)
- นำเข้าข้อมูลตั้งต้นจริงของโรงเรียน (ปีการศึกษา, นักเรียน, บุคลากร)
- คู่มือผู้ใช้สั้น ๆ ต่อบทบาท (ไม่ต้องเขียนตอนนี้ แต่ระบุเป็นงานในเฟสนี้)
- Go-live checklist + rollback plan (เก็บ Firestore export ก่อน publish ครั้งแรกของจริง)

**Definition of Done**
- [ ] Prod ใช้งานได้จริงโดย Admin ของโรงเรียน โดยไม่ต้องมีนักพัฒนาช่วยเปิดหน้าจอ
- [ ] มี rollback plan ที่ทดสอบแล้วอย่างน้อย 1 ครั้ง (dry-run กู้คืนจาก export)

**Dependency:** ทุก Phase ก่อนหน้า

---

## 2. ความเสี่ยง 5 อันดับแรก

ดูรายละเอียดเต็มพร้อมแนวทางลดความเสี่ยงใน [ARCHITECTURE.md § ความเสี่ยงและแนวทางลด](ARCHITECTURE.md#ความเสี่ยงและแนวทางลด) สรุปหัวข้อ:

1. **โควตา Google Apps Script** (MailApp, UrlFetchApp, 6 นาที/รัน) — เสี่ยงสุดช่วง Publish/PDF batch และ Phase 11
2. **Custom Claims delay** — role เปลี่ยนไม่มีผลทันทีที่ client เพราะ ID token cache
3. **PDF generation พร้อมกันจำนวนมาก** — ชน GAS execution limit ช่วงประกาศผล/ปิดภาคเรียน
4. **Security Rules ซับซ้อน/มีช่องโหว่** — state transition + role matrix มีเงื่อนไขจำนวนมาก เสี่ยงเขียนผิดจุดเดียวแล้วรั่วข้อมูล
5. **Service Account ใน GAS bypass Security Rules** — สคริปต์ที่ใช้ service account credential ไม่ผ่าน Rules เลย บั๊กจุดเดียวเท่ากับสิทธิ์ Admin เต็ม

---

## 3. ขั้นตอนถัดไป

รอการอนุมัติแผนนี้ (รวมถึงสมมติฐานในหัวข้อ 0) จากผู้ใช้ก่อน จึงจะเริ่มลงมือ **Phase 1 — Setup** ได้
