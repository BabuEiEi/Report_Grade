# SCHEMA.md — Firestore Schema, Indexes และ Security Rules

> คู่กับ [PLAN.md](PLAN.md) และ [ARCHITECTURE.md](ARCHITECTURE.md)

---

## 1. State Machine ของผลประเมิน (`assessments.status`)

> ร่างขึ้นจาก "กติกาสำคัญของ State" ที่ให้มา (ไฟล์ต้นฉบับ `state_diagram_revised.mermaid` ไม่ได้แนบเนื้อหามาในคำขอ) — มีจุดที่ต้องตีความเพิ่มเติมเพราะกติกาที่ให้มาระบุเฉพาะ transition ที่แต่ละบทบาททำได้ แต่ไม่ครอบคลุมทุก edge (เช่น หลัง Returned/Reopened กลับเข้าสู่กระบวนการแก้ไขอย่างไร) — ดูหมายเหตุการตีความท้ายหัวข้อ

```mermaid
stateDiagram-v2
    [*] --> Draft: ระบบสร้างบันทึกว่างเมื่อครูเริ่มกรอก

    Draft --> Submitted: Teacher ยืนยัน(checkbox)+ส่ง\n(ต้องอยู่ในช่วงกรอกตามปฏิทิน)

    Submitted --> Returned: Staff ส่งกลับ (ระบุเหตุผล)
    Submitted --> Verified: Staff ตรวจผ่าน

    Returned --> Draft: ระบบเปิดให้แก้ไขอีกครั้ง

    Verified --> Published: Admin ประกาศผล
    Verified --> Submitted: Admin ตีกลับให้ Staff ตรวจใหม่

    Published --> Reopened: Admin เปิดแก้ไข (บังคับระบุเหตุผล)
    Published --> Archived: Admin เก็บเข้าคลัง

    Reopened --> Draft: ระบบเปิดให้ Teacher แก้ไขใหม่ทั้งกระบวนการ

    Archived --> [*]

    note right of Published
        Student อ่านได้เฉพาะ document
        ของตนเองที่สถานะ
        Published หรือ Archived เท่านั้น
    end note
```

### หมายเหตุการตีความ (โปรดยืนยัน)

กติกาต้นฉบับระบุว่า **"Teacher เปลี่ยนได้เฉพาะ Draft→Submitted"** เท่านั้น แต่ `Returned` และ `Reopened` ก็เป็นสถานะที่ต้องให้ Teacher แก้ไขได้เช่นกัน หากตีความตรงตัวว่า Teacher ทำ transition ได้แค่ `Draft→Submitted` เพียงเส้นเดียว ก็จำเป็นต้องมี transition ระบบ (auto, ไม่ใช่ Teacher เป็นผู้เปลี่ยน) พาสถานะกลับไป `Draft` ก่อน:

- `Returned → Draft`: เกิดทันทีที่ Staff กด "ส่งกลับ" (เป็นส่วนหนึ่งของ transition เดียวกันฝั่ง Staff ไม่ใช่ action แยกของ Teacher)
- `Reopened → Draft`: เกิดทันทีที่ Admin กด "เปิดแก้ไข" (เป็นส่วนหนึ่งของ transition เดียวกันฝั่ง Admin)

ผลคือสถานะที่เก็บจริงใน UI ผู้ใช้อาจเห็นเป็น "ส่งกลับแก้ไข (อดีต Submitted)" หรือ "เปิดแก้ไข (อดีต Published)" เพื่อบอกบริบท แต่ค่า `status` ที่เก็บจะกลับเป็น `Draft` พร้อม field ประวัติ (`lastReturnedFrom`, `lastReopenedFrom`) ไว้แสดงผลและใช้ audit log — **ถ้าความต้องการจริงคือให้ `Returned`/`Reopened` เป็นสถานะที่ Teacher เห็นและแก้ไขได้ตรง ๆ (ไม่ auto-map เป็น Draft) โปรดแจ้งก่อนเริ่ม Phase 5/7** เพราะกระทบทั้ง schema, rules, และ UI

---

## 2. รายการ Collection ทั้งหมด

### 2.1 `config` (collection ของเอกสารตั้งค่าเดี่ยว ๆ, ใช้ document id คงที่)

| Document ID | คำอธิบาย |
|---|---|
| `config/school` | ข้อมูลโรงเรียน |
| `config/passwordPolicy` | นโยบายรหัสผ่าน |
| `config/pdfTemplate` | รูปแบบรายงาน PDF |

**`config/school`**
| Field | Type | หมายเหตุ |
|---|---|---|
| `name` | string | ชื่อโรงเรียน |
| `logoUrl` | string | path ใน Firebase Storage |
| `address` | string | |
| `principalName` | string | ชื่อ ผอ. |
| `reportHeaderText` | string | ข้อความหัวรายงาน PDF |
| `updatedAt` | timestamp | |
| `updatedBy` | reference (`users/{uid}`) | |

**`config/passwordPolicy`**
| Field | Type | หมายเหตุ |
|---|---|---|
| `minLength` | number | |
| `requireNumber` | boolean | |
| `requireSpecialChar` | boolean | |
| `updatedAt` | timestamp | |

**`config/pdfTemplate`**
| Field | Type | หมายเหตุ |
|---|---|---|
| `unitReportDocId` | string | Google Docs template ID (รายหน่วย) |
| `termSummaryDocId` | string | Google Docs template ID (สรุปภาคเรียน) |
| `updatedAt` | timestamp | |

---

### 2.2 `schoolYears/{yearId}`

| Field | Type | หมายเหตุ |
|---|---|---|
| `year` | number | พ.ศ. |
| `status` | string | `active` \| `closed` |
| `createdAt` | timestamp | |

**Subcollection `schoolYears/{yearId}/semesters/{semesterId}`**
| Field | Type | หมายเหตุ |
|---|---|---|
| `name` | string | เช่น "ภาคเรียนที่ 1" |
| `order` | number | 1, 2 |
| `entryPeriod.start` | timestamp | วันเปิดกรอก |
| `entryPeriod.end` | timestamp | วันปิดกรอก |
| `reviewDeadline` | timestamp | วันตรวจ (staff) ควรเสร็จ |
| `publishDate` | timestamp | วันประกาศตามแผน |
| `status` | string | `upcoming` \| `entryOpen` \| `reviewing` \| `published` \| `archived` |
| `visibleToStudents` | boolean | denormalized flag — true เมื่อ Admin ประกาศแล้ว (ใช้เร่ง query ฝั่ง Student) |

---

### 2.3 `gradeBands/{bandId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `name` | string | "ประถมต้น" / "ประถมปลาย" |
| `order` | number | |

### 2.4 `grades/{gradeId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `level` | number | 1–6 |
| `bandId` | reference (`gradeBands`) | |
| `order` | number | |

### 2.5 `classrooms/{classroomId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `gradeId` | reference (`grades`) | |
| `name` | string | เช่น "1/1" |
| `schoolYearId` | reference (`schoolYears`) | ห้องผูกกับปีการศึกษา (ห้องใหม่ทุกปี) |
| `homeroomTeacherId` | reference (`staff`) \| null | ครูประจำชั้น |

### 2.6 `subjects/{subjectId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `code` | string | |
| `name` | string | |
| `bandIds` | array\<reference `gradeBands`\> | รองรับวิชาที่ใช้ร่วมหลายกลุ่มระดับ |
| `status` | string | `active` \| `inactive` |
| `order` | number | |

### 2.7 `qualityLevels/{levelId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `order` | number | 1–4 |
| `name` | string | เริ่มต้น/พัฒนา/ชำนาญ/เชี่ยวชาญ |
| `description` | string | |

---

### 2.8 `students/{studentId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `studentCode` | string | รหัสนักเรียน, unique, ใช้เป็นส่วนหนึ่งของ login |
| `nationalId` | string (encrypted/masked ที่ระดับ UI) | เลขประจำตัวประชาชน — อ่านได้เฉพาะ Admin/Staff |
| `firstName`, `lastName` | string | |
| `currentClassroomId` | reference (`classrooms`) | denormalized เพื่อ query เร็ว |
| `currentGradeId` | reference (`grades`) | |
| `status` | string | `active` \| `transferred` \| `graduated` |
| `guardianName`, `guardianPhone`, `guardianEmail` | string | ใช้แจ้งเตือน (Phase 11) |
| `authUid` | string | uid ใน Firebase Auth ของนักเรียนคนนี้ |
| `createdAt`, `updatedAt` | timestamp | |

**Subcollection `students/{studentId}/enrollments/{enrollmentId}`**
| Field | Type | หมายเหตุ |
|---|---|---|
| `schoolYearId` | reference | |
| `semesterId` | reference | |
| `classroomId` | reference | |
| `seatNumber` | number | เลขที่ |
| `status` | string | `active` \| `withdrawn` |

---

### 2.9 `staff/{staffId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `authUid` | string | |
| `firstName`, `lastName` | string | |
| `email` | string | |
| `phone` | string | |
| `employeeCode` | string | |
| `status` | string | `active` \| `inactive` |
| `createdAt` | timestamp | |

> role (`admin`/`staff`/`teacher`) เก็บที่ Custom Claims ของ Auth ไม่ใช่ field ใน `staff` — `staff` เก็บเฉพาะข้อมูลโปรไฟล์บุคลากร ไม่ใช่แหล่งความจริงของสิทธิ์

### 2.10 `users/{uid}` (mirror สำหรับ UI listing เท่านั้น)
| Field | Type | หมายเหตุ |
|---|---|---|
| `role` | string | mirror ของ custom claim ณ เวลาที่ตั้งค่าล่าสุด (ใช้แสดงผล ไม่ใช้ตัดสินสิทธิ์ใน Rules) |
| `displayName` | string | |
| `linkedStaffId` | reference (`staff`) \| null | |
| `linkedStudentId` | reference (`students`) \| null | |
| `disabled` | boolean | |
| `createdAt` | timestamp | |

### 2.11 `teachingAssignments/{assignmentId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `teacherId` | reference (`staff`) | |
| `subjectId` | reference (`subjects`) | |
| `classroomId` | reference (`classrooms`) | |
| `schoolYearId`, `semesterId` | reference | |
| `status` | string | `active` \| `removed` |

---

### 2.12 `learningUnits/{unitId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `subjectId` | reference (`subjects`) | |
| `gradeId` | reference (`grades`) | |
| `code` | string | รหัสหน่วย |
| `order` | number | ลำดับ |
| `title` | string | ชื่อหน่วย |
| `description` | string | รายละเอียด |
| `status` | string | `proposed` \| `approved` \| `archived` |
| `createdBy` | reference (`users`) | |
| `approvedBy` | reference (`users`) \| null | |
| `visibleToStudents` | boolean | denormalized — true เมื่อมี assessment ของหน่วยนี้ถูก publish อย่างน้อย 1 รายการในภาคเรียนที่เกี่ยวข้อง |

---

### 2.13 `assessments/{assessmentId}` (collection หลักของระบบ)
| Field | Type | หมายเหตุ |
|---|---|---|
| `studentId` | reference (`students`) | |
| `enrollmentId` | reference | ผูกกับ enrollment ของภาคเรียนนั้น |
| `classroomId` | reference | denormalized เพื่อ query ตามห้อง |
| `teacherId` | reference (`staff`) | เจ้าของงาน |
| `subjectId` | reference (`subjects`) | |
| `unitId` | reference (`learningUnits`) | |
| `schoolYearId`, `semesterId` | reference | |
| `learningOutcomeDetail` | string ✓บังคับ | รายละเอียดผลการเรียนรู้ |
| `qualityLevelId` | reference (`qualityLevels`) ✓บังคับ | |
| `evidence` | string | หลักฐาน/พฤติกรรม |
| `unitFeedback` | string | ข้อเสนอแนะรายหน่วย |
| `guardianFeedback` | string ✓บังคับ | ข้อเสนอแนะถึงผู้ปกครอง |
| `strengths` | string | จุดเด่น |
| `areasToImprove` | string | ประเด็นควรพัฒนา |
| `supportPlan` | string | แผนส่งเสริม |
| `confirmedByTeacher` | boolean ✓บังคับก่อน submit | checkbox ยืนยันความถูกต้อง |
| `status` | string | `Draft` \| `Submitted` \| `Verified` \| `Published` \| `Archived` (ดู § 1) |
| `submittedAt`, `verifiedAt`, `publishedAt` | timestamp \| null | |
| `verifiedBy`, `publishedBy` | reference (`users`) \| null | |
| `lastReturnedFrom`, `lastReopenedFrom` | string \| null | เก็บสถานะก่อนหน้าไว้แสดงผล (ดูหมายเหตุ § 1) |
| `createdAt`, `updatedAt` | timestamp | |

**Subcollection `assessments/{assessmentId}/internalNotes/{noteId}`** (Non-negotiable #3 — แยก document เพื่อกัน Student อ่านได้เด็ดขาด)
| Field | Type | หมายเหตุ |
|---|---|---|
| `text` | string | |
| `authorId` | reference (`users`) | |
| `createdAt` | timestamp | |

---

### 2.14 `auditLogs/{logId}`
| Field | Type | หมายเหตุ |
|---|---|---|
| `entityType` | string | `assessment` \| `user` \| `config` \| `learningUnit` \| ... |
| `entityId` | string | |
| `action` | string | เช่น `status_change`, `create`, `update` |
| `fromStatus`, `toStatus` | string \| null | ใช้กับ `assessment` เท่านั้น |
| `reason` | string \| null | บังคับสำหรับ Return/Reopen |
| `actorId` | string (uid) | |
| `actorRole` | string | snapshot role ขณะทำรายการ |
| `timestamp` | timestamp | |
| `metadata` | map | ข้อมูลเสริมอื่น ๆ ตามบริบท |

### 2.15 `pdfJobs/{jobId}` (คิวงานพิมพ์ PDF, ดู ARCHITECTURE.md Phase 9)
| Field | Type | หมายเหตุ |
|---|---|---|
| `type` | string | `unitReport` \| `termSummary` |
| `targetStudentIds` | array\<string\> | |
| `requestedBy` | string (uid) | |
| `status` | string | `queued` \| `processing` \| `done` \| `failed` |
| `resultUrls` | array\<string\> | |
| `createdAt`, `completedAt` | timestamp | |

---

## 3. Composite Indexes ที่จำเป็น (`firestore.indexes.json`)

| Collection | Fields (ลำดับ) | ใช้กับหน้าจอ/ query |
|---|---|---|
| `assessments` | `semesterId ASC, classroomId ASC, status ASC` | ตรวจความพร้อมก่อนประกาศ (Phase 7) |
| `assessments` | `teacherId ASC, status ASC, updatedAt DESC` | "งานของฉัน" (Teacher, Phase 5) |
| `assessments` | `studentId ASC, status ASC, semesterId ASC` | Student dashboard (Phase 8) |
| `assessments` | `unitId ASC, status ASC` | ตรวจสอบ–ส่งกลับ ตามหน่วย (Staff, Phase 6) |
| `assessments` | `classroomId ASC, semesterId ASC, status ASC` | สถานะติดตามงานรายห้อง (Staff, Phase 4) |
| `learningUnits` | `subjectId ASC, gradeId ASC, order ASC` | หน้าจอรายวิชา–หน่วยการเรียนรู้ |
| `teachingAssignments` | `teacherId ASC, schoolYearId ASC, semesterId ASC` | มอบหมายครู / งานของฉัน |
| `students/{id}/enrollments` | `schoolYearId ASC, semesterId ASC` | ค้นหานักเรียนตามภาคเรียน |
| `auditLogs` | `entityId ASC, timestamp DESC` | Timeline ของ assessment 1 รายการ |
| `auditLogs` | `actorId ASC, timestamp DESC` | ประวัติที่ Teacher เป็น actor (ขอบเขตจำกัด) |

> Single-field index ของ Firestore (default) ครอบคลุมการ query ตามฟิลด์เดียวอยู่แล้ว ตารางนี้ระบุเฉพาะ **composite index** ที่ต้องประกาศเพิ่มใน `firestore.indexes.json`

---

## 4. Security Rules (Pseudocode) — Map ตรงกับตารางสิทธิ์ทีละแถว

### 4.1 Helper functions

```
function isSignedIn() {
  return request.auth != null;
}
function role() {
  return request.auth.token.role; // 'admin' | 'staff' | 'teacher' | 'student'
}
function isAdmin()   { return isSignedIn() && role() == 'admin'; }
function isStaff()   { return isSignedIn() && role() == 'staff'; }
function isTeacher() { return isSignedIn() && role() == 'teacher'; }
function isStudent() { return isSignedIn() && role() == 'student'; }

function isOwnTeacherRecord(data) {
  return isTeacher() && data.teacherId == request.auth.uid; // ใช้ staff.authUid == request.auth.uid ผ่าน lookup ล่วงหน้า
}
function isOwnStudentRecord(data) {
  return isStudent() && data.studentId == request.auth.uid; // ใช้ students.authUid == request.auth.uid
}

function withinEntryPeriod(semesterId) {
  let sem = get(/databases/$(database)/documents/schoolYears/$(anyYear)/semesters/$(semesterId)).data;
  return request.time >= sem.entryPeriod.start && request.time <= sem.entryPeriod.end;
}

function isPublishedOrArchived(status) {
  return status == 'Published' || status == 'Archived';
}
```

> หมายเหตุ implementation: การ map `teacherId`/`studentId` (ที่อ้างถึง document id ใน `staff`/`students`) ↔ `request.auth.uid` (Auth uid) ทำได้ 2 ทาง — (ก) เก็บ `authUid` เป็น field แล้ว rules ทำ `get()` เพิ่ม 1 ครั้งเพื่อเทียบ หรือ (ข) **ให้ document id ของ `staff`/`students` เท่ากับ Auth uid ตั้งแต่สร้าง** เพื่อเทียบตรง ๆ โดยไม่ต้อง `get()` เพิ่ม (ประหยัด read quota กว่า) — แนะนำแบบ (ข) และจะล็อกไว้เป็นข้อกำหนดออกแบบใน Phase 2/4

### 4.2 Map กับตารางสิทธิ์ (14 แถว)

| # | ฟังก์ชันในตารางสิทธิ์ | Collection | Security Rules (pseudocode) |
|---|---|---|---|
| 1 | จัดการบัญชีและกำหนดสิทธิ์ | `users/{uid}` | `allow read: if isAdmin() \|\| request.auth.uid == uid;`<br>`allow write: if isAdmin();`<br>(การตั้งค่า Custom Claims จริงทำผ่าน GAS+Identity Toolkit ไม่ใช่ Firestore write — เอกสารนี้เป็นแค่ mirror) |
| 2 | กำหนดปี/ภาคเรียน/ช่วงเวลา | `schoolYears/**`, `.../semesters/**` | `allow read: if isSignedIn();`<br>`allow write: if isAdmin();` |
| 3 | กำหนดรายวิชาตามระดับชั้น | `subjects/{id}`, `qualityLevels/{id}`, `gradeBands/{id}`, `grades/{id}` | `allow read: if isSignedIn();`<br>`allow create, update: if isAdmin() \|\| (isStaff() && request.resource.data.status == 'draft');`<br>`allow delete: if isAdmin();` |
| 4 | จัดการข้อมูลนักเรียนและห้อง | `students/{id}`, `.../enrollments/{id}`, `classrooms/{id}` | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && existsTeachingAssignmentForClassroom(resource.data.currentClassroomId)) \|\| (isStudent() && studentId == request.auth.uid);`<br>`allow write: if isAdmin() \|\| isStaff();` |
| 5 | กำหนดครู–วิชา–ห้อง | `teachingAssignments/{id}` | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && resource.data.teacherId == request.auth.uid);`<br>`allow write: if isAdmin() \|\| isStaff();` |
| 6 | จัดการหน่วยการเรียนรู้ | `learningUnits/{id}` | `allow read: if isAdmin() \|\| isStaff() \|\| isTeacher() \|\| (isStudent() && resource.data.visibleToStudents == true);`<br>`allow create: if isAdmin() \|\| isStaff() \|\| isTeacher() && request.resource.data.status == 'proposed';`<br>`allow update: if (isAdmin()) \|\| (isStaff() && resource.data.status != 'approved') \|\| (isStaff() \|\| isTeacher()) && onlyChangingNonStatusFields();`<br>`// เฉพาะ Admin เปลี่ยน status เป็น 'approved' ได้` |
| 7 | กรอก/ส่งผลประเมิน | `assessments/{id}` | `allow create: if isTeacher() && request.resource.data.teacherId == request.auth.uid && request.resource.data.status == 'Draft' && withinEntryPeriod(request.resource.data.semesterId);`<br>`allow update: if isTeacher() && resource.data.teacherId == request.auth.uid && ((resource.data.status == 'Draft' && request.resource.data.status == 'Draft') \|\| (resource.data.status == 'Draft' && request.resource.data.status == 'Submitted' && request.resource.data.confirmedByTeacher == true && withinEntryPeriod(resource.data.semesterId)));` |
| 8 | ตรวจความครบถ้วน | `assessments/{id}` (read) | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && resource.data.teacherId == request.auth.uid);` |
| 9 | ส่งกลับแก้ไข | `assessments/{id}` (update) | `allow update: if (isStaff() && resource.data.status == 'Submitted' && request.resource.data.status in ['Returned','Verified'] && (request.resource.data.status != 'Returned' \|\| request.resource.data.reason is string)) \|\| (isAdmin() && resource.data.status == 'Verified' && request.resource.data.status == 'Submitted' && request.resource.data.reason is string);` |
| 10 | ประกาศ/ยกเลิกประกาศ | `assessments/{id}` (update) | `allow update: if isAdmin() && ((resource.data.status == 'Verified' && request.resource.data.status == 'Published') \|\| (resource.data.status == 'Published' && request.resource.data.status == 'Reopened' && request.resource.data.reason is string) \|\| (resource.data.status == 'Published' && request.resource.data.status == 'Archived'));` |
| 11 | ดูผลก่อนประกาศ | `assessments/{id}` (read, status ก่อน Published) | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && resource.data.teacherId == request.auth.uid);` (ครอบคลุมโดยกฎเดียวกับแถว 8) |
| 12 | ดูผลที่ประกาศแล้ว | `assessments/{id}` (read, status Published/Archived) | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && resource.data.teacherId == request.auth.uid) \|\| (isStudent() && resource.data.studentId == request.auth.uid && isPublishedOrArchived(resource.data.status));` |
| 13 | พิมพ์/ดาวน์โหลดรายงาน | `pdfJobs/{id}` + อ่าน `assessments` ผ่าน GAS (ใช้ ID token ผู้เรียก) | `allow create: if canReadAllTargets(request.resource.data.targetStudentIds);`<br>`// สิทธิ์จริงตัดสินจากกฎแถว 11/12 ที่ GAS อ้างอิงผ่าน ID token — ไม่มีกฎพิเศษแยกสำหรับ PDF` |
| 14 | ดูประวัติการแก้ไข | `auditLogs/{id}` | `allow read: if isAdmin() \|\| isStaff() \|\| (isTeacher() && (resource.data.actorId == request.auth.uid \|\| isOwnAssessmentEntity(resource.data)));`<br>`allow write: if false; // เขียนได้เฉพาะผ่าน trusted server-side logic (service account) ไม่ใช่ client โดยตรง` |

### 4.3 กฎพิเศษ: `internalNotes` (Non-negotiable #3)

```
match /assessments/{assessmentId}/internalNotes/{noteId} {
  allow read, write: if isAdmin() || isStaff() ||
    (isTeacher() && get(/databases/$(database)/documents/assessments/$(assessmentId)).data.teacherId == request.auth.uid);
  // isStudent() ไม่ปรากฏในเงื่อนไขนี้เลย ไม่ใช่แค่ false — กันการหลงลืมแก้ไขในอนาคต
}
```

### 4.4 กฎ default (ปิดท้ายไฟล์ rules เสมอ)

```
match /{document=**} {
  allow read, write: if false; // deny-by-default ทุก path ที่ไม่ถูกระบุไว้ข้างบน
}
```

---

## 5. Checklist สอดคล้องกับเงื่อนไขคุณภาพ (Non-negotiable)

| ข้อ | วิธีที่ schema/rules นี้ตอบโจทย์ |
|---|---|
| 1. สิทธิ์บังคับที่ Rules ไม่ใช่แค่ซ่อน UI | ทุกแถวในตารางสิทธิ์ § 4.2 map ตรงกับ `firestore.rules` จริง ไม่มีกฎใดพึ่ง client-side check อย่างเดียว |
| 2. ช่วงเวลากรอกบังคับทั้ง UI และ Rules | `withinEntryPeriod()` อยู่ในกฎ `create`/`update` ของ `assessments` โดยตรง (แถว 7) |
| 3. หมายเหตุภายในไม่ถึง client นักเรียน | แยกเป็น subcollection `internalNotes` ต่างหาก ไม่ใช่ field เดียวกับเอกสารหลัก (§ 4.3) |
| 4. PDF ภาษาไทยฟอนต์ Sarabun ผ่าน GAS | `config/pdfTemplate` เก็บ template id, GAS merge ผ่าน Docs API (รายละเอียดใน ARCHITECTURE.md Phase 9) |
| 5. รองรับหลักร้อยถึงพันคนบน Spark plan | ดูตาราง § 7 ใน ARCHITECTURE.md — สเกล <500 คนที่ยืนยันมาอยู่ใน budget สบาย |

---

## 6. คำถามเปิดที่ยังต้องตัดสินใจก่อน Phase 5/6/7

1. การตีความ `Returned`/`Reopened` → auto-map เป็น `Draft` ทันที (ตามที่ร่างไว้ใน § 1) ตรงกับความต้องการจริงหรือไม่ หรือต้องการให้เป็นสถานะที่ยังคงอยู่จนกว่า Teacher จะกดปุ่มแยกต่างหาก?
2. Document id ของ `students`/`staff` ให้เท่ากับ Auth `uid` เลย (แนะนำ เพื่อประหยัด read ใน Rules) — ยอมรับแนวทางนี้หรือต้องการ id รูปแบบอื่น (เช่น รหัสนักเรียนเป็น id)?
3. แถว 6 (หน่วยการเรียนรู้) Staff มีสิทธิ์ "สร้าง/แก้ไข" เต็ม แต่ตารางสิทธิ์ก็ระบุ Admin "อนุมัติ" เท่านั้น — ต้องการให้ Staff แก้ไขหน่วยที่ `approved` แล้วได้ไหม (ปัจจุบันร่างไว้ว่าห้าม ต้องกลับไป `proposed` ก่อน)?
