/**
 * คืนข้อความยืนยันว่า Apps Script Web App ถูก deploy แล้ว
 * ใช้เป็นจุดเริ่มตรวจสอบ Phase 1 ก่อนมี endpoint ธุรกิจใน Phase ถัดไป
 */
function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({
      ok: true,
      message: 'Apps Script พร้อมใช้งานสำหรับ Phase 1',
      timestamp: new Date().toISOString()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * รองรับ action แบบง่ายสำหรับงานตั้งต้น เช่น ตรวจการเชื่อมต่อ Firestore ผ่าน service account
 */
function doPost(e) {
  var requestBody = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
  var action = requestBody.action || '';

  if (action === 'firestoreHealthcheck') {
    return ContentService
      .createTextOutput(JSON.stringify(runFirestoreHealthcheck()))
      .setMimeType(ContentService.MimeType.JSON);
  }

  return ContentService
    .createTextOutput(JSON.stringify({
      ok: false,
      message: 'ไม่พบ action ที่ร้องขอ'
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * ทดสอบอ่าน collection ว่างผ่าน Firestore REST ด้วย service account
 * ถ้า config ครบและได้ HTTP 200 จะถือว่าท่อ GAS → Firestore พร้อมสำหรับงาน import/PDF ในอนาคต
 */
function runFirestoreHealthcheck() {
  return ReportGradeFirestoreClient.listDocuments('phase1Healthcheck', 1);
}