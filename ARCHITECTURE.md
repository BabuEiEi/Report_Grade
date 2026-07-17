# ARCHITECTURE.md — สถาปัตยกรรมระบบบันทึกและประกาศผลการประเมินรายหน่วยการเรียนรู้

> คู่กับ [PLAN.md](PLAN.md) และ [SCHEMA.md](SCHEMA.md) — ดูสมมติฐานที่ยังรออนุมัติใน [PLAN.md § 0](PLAN.md#0-สมมติฐานที่ใช้ในการวางแผน-โปรดยืนยันแก้ไขก่อนอนุมัติแผน)

---

## 1. ภาพรวมสถาปัตยกรรม

```mermaid
flowchart LR
    subgraph Client["Client (Browser)"]
        UI["HTML + Tailwind CSS + SweetAlert2\n(Static, hosted)"]
    end

    subgraph FB["Firebase (Spark Plan)"]
        Auth["Firebase Authentication\nEmail/Password + Custom Claims (role)"]
        FS["Cloud Firestore\n+ Security Rules (บังคับสิทธิ์จริง)"]
        Hosting["Firebase Hosting\n(เสิร์ฟไฟล์ static ทั้งหมด)"]
        Storage["Firebase Storage\n(โลโก้/ไฟล์แนบเล็กๆ)"]
    end

    subgraph GAS["Google Apps Script (นอก Firebase)"]
        Import["Import Sheets → Firestore"]
        Pdf["Docs Template → PDF (Sarabun)"]
        Mail["MailApp แจ้งเตือน"]
        Trigger["Time-driven Trigger\n(ปฏิทิน/queue)"]
    end

    UI -- "Firebase SDK (client)" --> Auth
    UI -- "Firebase SDK (client, ผ่าน Security Rules)" --> FS
    Hosting --> UI
    UI -- "Firebase ID token" --> Import
    UI -- "Firebase ID token" --> Pdf

    Import -- "Firestore REST\n(service account, ตรรกะเช็คสิทธิ์เอง)" --> FS
    Pdf -- "Firestore REST\n(ใช้ ID token ของผู้เรียก → Rules บังคับ)" --> FS
    Mail -- "Firestore REST (service account, read-only)" --> FS
    Trigger --> Import
    Trigger --> Pdf
    Trigger --> Mail
    Import -. "Google Sheets" .-> SheetsSrc[("Google Sheets\nนำเข้านักเรียน")]
    Pdf -. "Google Docs API" .-> DocsTpl[("Google Docs Template\nฟอนต์ Sarabun")]
```

**หลักการสำคัญ:** Firestore Security Rules คือ**จุดบังคับสิทธิ์ที่แท้จริงจุดเดียว** ทั้ง Client SDK และ GAS (เมื่อใช้ ID token ของผู้ใช้) ต้องผ่านมันเสมอ ยกเว้นสคริปต์ระบบที่จำเป็นต้องใช้ service account (ดู § 4 ความเสี่ยงข้อ 5)

---

## 2. การแบ่งหน้าที่ Firebase vs GAS

| งาน | อยู่ที่ | เหตุผล |
|---|---|---|
| UI ทั้งหมด, routing, form, validation เบื้องต้น | **Firebase Hosting** (static) | ไม่มี backend server แยก ลดต้นทุน/ความซับซ้อน |
| Login, บทบาท (Custom Claims) | **Firebase Auth** | มาตรฐาน, ผูกกับ Security Rules ได้ตรง (`request.auth.token.role`) |
| ข้อมูลทั้งหมด (config, นักเรียน, assessment, audit log) | **Cloud Firestore** | real-time, offline cache, query แบบ role-based ผ่าน Rules |
| บังคับสิทธิ์ฝั่ง server | **Firestore Security Rules** | Non-negotiable #1 — ต้องบังคับที่ server ไม่ใช่แค่ซ่อน UI |
| สร้าง PDF จาก Google Docs template | **GAS** | Firebase ไม่มีบริการ render Google Docs; Docs API ใช้ได้ฟรีผ่าน GAS |
| นำเข้าข้อมูลจาก Google Sheets | **GAS** | Sheets API ธรรมชาติของ GAS, ไม่ต้องเปิด public API แยก |
| ส่งอีเมลแจ้งเตือน | **GAS (MailApp)** | ฟรีในโควตา Workspace/Gmail ไม่ต้องผูกบริการอีเมลภายนอก |
| งานตามกำหนดเวลา (ปฏิทินประกาศผล, เตือนก่อนปิดกรอก) | **GAS Time-driven Trigger** | Firebase Spark ไม่มี Cloud Scheduler/Functions ให้ใช้ฟรีในระดับที่ต้องการ |
| ตั้งค่า Custom Claims | **GAS → Identity Toolkit REST** (`accounts:update`) | ไม่มี Admin SDK ใน GAS โดยตรง ต้องเรียก REST ด้วย service account token |

**กติกาการเรียก Firestore REST จาก GAS (สำคัญ ต้องยึดตลอดโปรเจกต์):**

| บริบท | ใช้ Bearer token แบบไหน | ผลลัพธ์ |
|---|---|---|
| ผู้ใช้กดปุ่มในหน้าเว็บ → เรียก GAS Web App endpoint (เช่น ขอ PDF ของตนเอง) | ส่ง **Firebase ID token ของผู้ใช้** ไปกับ request → GAS ใช้ token เดียวกันนั้นยิง Firestore REST ต่อ | **Security Rules มีผลบังคับปกติ** เสมือนผู้ใช้เรียกเอง ปลอดภัยเทียบเท่า client SDK |
| Time-driven trigger / bulk import ที่ไม่มีผู้ใช้ริเริ่ม | **Service Account OAuth2 access token** (สิทธิ์ `roles/datastore.user`) | **ข้าม Security Rules ทั้งหมด** (เทียบเท่า Admin SDK) — ต้องเขียนตรรกะตรวจสอบเงื่อนไขซ้ำในโค้ด GAS เอง (ดูความเสี่ยงข้อ 5) |

---

## 3. Workflow หลัก (Mermaid Flowchart)

> ร่างขึ้นจากข้อกำหนด "Workflow หลัก" และตารางสิทธิ์/State rules ที่ให้มา (ไฟล์ต้นฉบับ `flowchart_revised.mermaid` ไม่ได้แนบเนื้อหามาในคำขอ — โปรดตรวจทานและแก้ไขได้ก่อนเริ่ม Phase 1)

```mermaid
flowchart TD
    A["Admin: ตั้งค่าปีการศึกษา / ภาคเรียน / ปฏิทิน"] --> B["Admin: กำหนดกลุ่มระดับ + รายวิชา + เกณฑ์คุณภาพ 4 ระดับ"]
    B --> C["Staff: นำเข้า/จัดเตรียมข้อมูลนักเรียน + ห้องเรียน (ผ่าน GAS จาก Sheets)"]
    C --> D["Staff: มอบหมายครู–วิชา–ห้อง + ครูประจำชั้น"]
    D --> E["Staff/Teacher: เสนอหน่วยการเรียนรู้"]
    E --> F["Admin: อนุมัติหน่วยการเรียนรู้"]
    F --> G{"ถึงช่วงเวลากรอกผล\nตามปฏิทินหรือยัง?"}
    G -- ยัง --> G
    G -- ถึงแล้ว --> H["Teacher: กรอกแบบบันทึกผล\nรายหน่วย × รายนักเรียน (Draft)"]
    H --> I["Teacher: ติ๊กยืนยันความถูกต้อง + ส่ง\n(Draft → Submitted)"]
    I --> J["Staff: ตรวจสอบความครบถ้วน"]
    J -- ไม่ผ่าน --> K["Staff: ส่งกลับแก้ไข\n(Submitted → Returned, ระบุเหตุผล)"]
    K --> H
    J -- ผ่าน --> L["Verified"]
    L --> M["Admin: ตรวจความพร้อมก่อนประกาศ\n(ทุกห้อง/ทุกวิชาในภาคเรียน)"]
    M -- ไม่ครบ --> N["Admin: ตีกลับให้ Staff ตรวจใหม่\n(Verified → Submitted)"]
    N --> J
    M -- ครบถ้วน --> O["Admin: ประกาศผลตามวันในปฏิทิน\n(Verified → Published)"]
    O --> P["GAS Trigger: แจ้งเตือนผู้ปกครอง/นักเรียนทางอีเมล"]
    O --> Q["Student: ดูผลของตนเองใน Dashboard"]
    O --> R["ผู้มีสิทธิ์ทุกบทบาท: พิมพ์/ดาวน์โหลด PDF\n(GAS + Google Docs Template)"]
    O --> S{"Admin ต้องแก้ไข\nหลังประกาศหรือไม่?"}
    S -- ใช่ --> T["Admin: เปิดแก้ไข\n(Published → Reopened, บังคับระบุเหตุผล)"]
    T --> H
    S -- ไม่ใช่ --> U["Admin: เก็บเข้าคลังเมื่อปิดภาคเรียน\n(Published → Archived)"]
    U --> V(["จบรอบภาคเรียนนี้"])

    style O fill:#22c55e,color:#fff
    style K fill:#f59e0b,color:#fff
    style T fill:#f59e0b,color:#fff
    style Q fill:#3b82f6,color:#fff
    style R fill:#3b82f6,color:#fff
```

ทุกลูกศรที่เปลี่ยนสถานะ (`H→I`, `J→K`, `J→L`, `M→N`, `L/M→O`, `O→T`, `O→U`) ต้องเขียน Audit Log — รายละเอียด state machine ระดับเอกสารเดียว ดูที่ [SCHEMA.md § State Machine](SCHEMA.md#state-machine-ของผลประเมิน)

---

## 4. โครงสร้างโฟลเดอร์โปรเจกต์

```
report-grade-system/
├── firebase.json
├── .firebaserc                    # alias: dev → report-grade-dev, prod → report-grade-prod
├── firestore.rules
├── firestore.indexes.json
├── storage.rules
├── .gitignore                     # กัน service-account key, node_modules
│
├── public/                        # Firebase Hosting root — โค้ด frontend ทั้งหมด
│   ├── index.html                 # หน้า Login + ลืมรหัสผ่าน
│   ├── admin/
│   │   ├── dashboard.html
│   │   ├── users.html                     # ผู้ใช้และสิทธิ์
│   │   ├── school-years.html              # ปี–ภาคเรียน–รอบประกาศ
│   │   ├── school-config.html
│   │   ├── students-classes.html          # นักเรียน–ชั้น–ห้อง (โหมด full-access)
│   │   ├── subjects-units.html            # รายวิชา–หน่วยการเรียนรู้ (โหมดอนุมัติ)
│   │   ├── quality-levels.html
│   │   ├── teacher-assignments.html       # มอบหมายครู (มุมมอง Admin)
│   │   ├── readiness-check.html           # ตรวจความพร้อมก่อนประกาศ
│   │   ├── publish.html
│   │   └── audit-log.html
│   ├── staff/
│   │   ├── dashboard.html
│   │   ├── import.html
│   │   ├── data-quality.html
│   │   ├── students-classes.html          # โหมด staff-access
│   │   ├── teacher-assignments.html
│   │   ├── learning-units.html            # โหมดเสนอ/แก้ไข
│   │   └── review.html                    # ตรวจสอบ–ส่งกลับ
│   ├── teacher/
│   │   ├── dashboard.html
│   │   ├── my-tasks.html
│   │   └── assessment-form.html           # แบบบันทึกของครู
│   ├── student/
│   │   └── dashboard.html
│   └── shared/
│       ├── css/
│       │   └── tailwind.output.css        # build output (ไม่แก้ตรง ๆ)
│       ├── js/
│       │   ├── firebase-config.js
│       │   ├── auth.js
│       │   ├── route-guard.js
│       │   └── api/                       # 1 module ต่อ 1 collection/domain
│       │       ├── config.js
│       │       ├── schoolYears.js
│       │       ├── subjects.js
│       │       ├── qualityLevels.js
│       │       ├── students.js
│       │       ├── teachingAssignments.js
│       │       ├── learningUnits.js
│       │       ├── assessments.js
│       │       ├── internalNotes.js
│       │       ├── auditLog.js
│       │       ├── publish.js
│       │       ├── studentView.js
│       │       └── pdfReport.js
│       └── img/
│
├── src/
│   └── tailwind.input.css                 # ต้นทางก่อน build
│
├── apps-script/
│   ├── appsscript.json
│   ├── .clasp.json                        # ชี้ scriptId แยก dev/prod
│   └── src/
│       ├── Code.gs                        # entrypoint / doGet-doPost router
│       ├── Auth/
│       │   └── FirebaseAuthClient.gs      # Identity Toolkit REST wrapper
│       ├── Firestore/
│       │   └── FirestoreClient.gs         # Firestore REST wrapper (รับ token แบบ inject ได้)
│       ├── Import/
│       │   └── SheetsImport.gs
│       ├── Pdf/
│       │   ├── ReportGenerator.gs
│       │   └── PdfJobQueue.gs
│       ├── Mail/
│       │   └── Notifications.gs
│       ├── Triggers/
│       │   ├── TimeDrivenTriggers.gs
│       │   └── PublishReminder.gs
│       └── Config/
│           └── ScriptProperties.gs        # อ่าน/เขียน environment config, service-account key
│
├── tests/
│   ├── rules/                             # Firestore Rules unit tests
│   └── qa-checklist.md
│
├── scripts/
│   └── deploy.sh
│
└── docs/
    ├── PLAN.md
    ├── ARCHITECTURE.md
    └── SCHEMA.md
```

---

## 5. การจัดการ Environment / Config

| ประเด็น | แนวทาง |
|---|---|
| แยก dev/prod | Firebase project แยกกันจริง (`report-grade-dev`, `report-grade-prod`) ผ่าน `.firebaserc` alias — ไม่ใช้ project เดียวแล้วแยกด้วย collection prefix |
| Firebase Web config (apiKey ฯลฯ) | ไม่ใช่ความลับ ฝังใน `public/shared/js/firebase-config.js` ได้ตรง ๆ ต่อ environment (คนละไฟล์ หรือ build-time replace) |
| Service Account key (GAS) | เก็บใน `PropertiesService.getScriptProperties()` ของแต่ละ GAS project (dev/prod แยก script project) **ห้าม commit ลง repo เด็ดขาด** |
| ค่าที่ปรับได้โดย Admin (โรงเรียน, ปฏิทิน, รายวิชา, เกณฑ์คุณภาพ, นโยบายรหัสผ่าน, รูปแบบ PDF) | เก็บใน Firestore (`config/*` และ collection ที่เกี่ยวข้อง) **ห้าม hardcode ในโค้ดทุกกรณี** ตามข้อกำหนด |
| GAS project ↔ Firebase project | ผูก GAS standalone script เข้ากับ Google Cloud project เดียวกับ Firebase project (ผ่าน Project Settings ของ Apps Script) เพื่อให้ IAM/Service Account ใช้ร่วมกันได้ |
| Deploy pipeline | `scripts/deploy.sh <env>` รัน `firebase use <env>` → `firebase deploy` → `clasp push --scriptId <env-specific>` เป็นลำดับเดียวกันทุกครั้ง กันหลุด env |
| Secrets อื่น ๆ (เช่น Docs template ID) | Template ID **ไม่ใช่ความลับ** เก็บใน Firestore `config/pdfTemplate` ได้ตรง ๆ (ต่างจาก service account key) |

---

## 6. ความเสี่ยงและแนวทางลด

### 1. โควตา Google Apps Script
- **ความเสี่ยง:** MailApp (100 อีเมล/วันสำหรับบัญชี Gmail ทั่วไป, 1,500/วันถ้าเป็น Workspace), UrlFetchApp (20,000 คำขอ/วัน), และ **execution time limit 6 นาที/การรัน** — ช่วง Publish หรือส่งอีเมลแจ้งผู้ปกครองพร้อมกันเสี่ยงชนโควตา/timeout
- **แนวทางลด:** ประมวลผลเป็นคิว (`pdfJobs`, mail queue) + time-driven trigger ทยอยรันทีละ batch เล็ก, เก็บ cursor ใน Script Properties เพื่อ resume ได้ถ้า timeout, ยืนยันว่าโรงเรียนใช้ Google Workspace for Education เพื่อโควตาอีเมลสูงขึ้น (ดูสมมติฐานใน PLAN.md)

### 2. Custom Claims delay
- **ความเสี่ยง:** เมื่อ Admin เปลี่ยน role ผู้ใช้ผ่าน Identity Toolkit REST, ID token ที่ client ถืออยู่ (อายุสูงสุด 1 ชม.) ยัง carry role เก่าจนกว่าจะ refresh
- **แนวทางลด:** หลังเปลี่ยน role เรียก `user.getIdToken(true)` บังคับ refresh ทันทีถ้าเป็นการเปลี่ยนของ session ปัจจุบัน, และถ้าเปลี่ยนของผู้ใช้อื่นให้แจ้งผู้ใช้นั้น logout/login ใหม่ — บันทึกพฤติกรรมนี้ใน UI ให้ชัดเจน ไม่ปล่อยให้ดูเหมือน bug

### 3. PDF generation พร้อมกันจำนวนมาก
- **ความเสี่ยง:** วันประกาศผล/ปิดภาคเรียน มีคนกดพิมพ์พร้อมกันจำนวนมาก (ทั้งห้อง/ทั้งโรงเรียน) ชน GAS execution limit หรือ Google Docs API rate limit
- **แนวทางลด:** คิวงาน `pdfJobs` + trigger ประมวลผลทีละ N รายการ, แจ้งสถานะ "กำลังสร้าง/พร้อมดาวน์โหลด" แทนการรอ synchronous, จำกัดจำนวน batch ต่อคำขอในหน้า UI

### 4. Security Rules ซับซ้อน/มีช่องโหว่
- **ความเสี่ยง:** state transition matrix (7 สถานะ × 4 บทบาท) + ตารางสิทธิ์ 14 แถว ทำให้ rules มีเงื่อนไขจำนวนมาก เขียนผิดจุดเดียวอาจรั่วข้อมูล (เช่น หมายเหตุภายในหลุดถึง Student) หรือบล็อกการทำงานปกติ
- **แนวทางลด:** Phase 12 (Rules Unit Testing) ครอบคลุมทุกแถวตารางสิทธิ์ก่อน go-live, แยก `internalNotes` เป็น subcollection ต่างหากแทน field-level hiding (Firestore ไม่มี field-level security), code review เฉพาะไฟล์ `firestore.rules` ทุกครั้งที่แก้

### 5. Service Account ใน GAS bypass Security Rules
- **ความเสี่ยง:** สคริปต์ที่ใช้ service-account OAuth2 token (bulk import, mail trigger) ข้าม Security Rules ทั้งหมด เทียบเท่าสิทธิ์ Admin เต็ม บั๊กจุดเดียวในสคริปต์เหล่านี้ = ข้อมูลรั่ว/แก้ผิดทั้งระบบได้โดยไม่มี Rules ช่วยกัน
- **แนวทางลด:** จำกัดให้เฉพาะ endpoint ที่จำเป็นจริง ๆ ใช้ service account (import, scheduled trigger); endpoint ที่มีผู้ใช้ริเริ่ม (PDF ของตนเอง) ให้ forward ID token แทนเสมอ (ดู § 2 ตาราง), เขียนตรรกะตรวจสอบเงื่อนไขซ้ำอย่างเข้มงวดในสคริปต์กลุ่ม service-account พร้อม code review เพิ่มเติมเฉพาะไฟล์กลุ่มนี้

---

## 7. ข้อจำกัดที่ยึดตาม Firebase Spark Plan (สำหรับสเกล < 500 คน)

| ทรัพยากร | โควตา Spark ฟรี | ประเมินความเพียงพอ |
|---|---|---|
| Firestore reads | 50,000/วัน | เพียงพอมาก แม้วันประกาศผลที่ทุกคนเปิดดูพร้อมกัน |
| Firestore writes | 20,000/วัน | Publish batch ~450 records + audit log คู่ = ~900 writes/ครั้ง ยังเหลือมาก |
| Firestore storage | 1 GiB | ข้อมูลตัวอักษรล้วน สเกลนี้ไม่ชนแน่นอน |
| Firebase Storage | 5 GB เก็บ / 1 GB ต่อวัน download | โลโก้/asset สแตติกเท่านั้น ไม่ชน |
| Hosting | 10 GB เก็บ / 360 MB ต่อวัน transfer | เพียงพอสำหรับเว็บ static ขนาดนี้ |
| GAS execution | 6 นาที/รัน, 90 นาที/วันรวม (บัญชีทั่วไป) | ต้องออกแบบเป็นคิว (ดูความเสี่ยงข้อ 1, 3) ไม่พึ่ง single-run ยาว |

**สรุป:** สเกล <500 คนอยู่ใน Spark plan ได้สบาย จุดที่ต้องระวังจริงคือ **เวลา execution ของ GAS** ไม่ใช่โควตา Firestore
