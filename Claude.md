# ระบบบันทึกและประกาศผลการประเมินรายหน่วยการเรียนรู้

## Stack
Firebase (Auth/Firestore/Hosting) + Google Apps Script + HTML/Tailwind/SweetAlert2

## กติกาการทำงาน
- อ่าน PLAN.md, ARCHITECTURE.md, SCHEMA.md ก่อนแก้โค้ดทุกครั้ง
- ห้ามเปลี่ยน tech stack หรือ schema โดยไม่ถามก่อน
- สิทธิ์บังคับที่ Security Rules เสมอ / ห้าม hardcode รายวิชา-เกณฑ์
- ภาษาไทยทั้ง UI และ commit message / ใช้ SweetAlert2 แทน alert()
- จบงานทุกครั้งให้อัปเดตสถานะใน PLAN.md