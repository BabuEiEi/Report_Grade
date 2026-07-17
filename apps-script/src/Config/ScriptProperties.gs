var ReportGradeScriptProperties = (function () {
  /**
   * อ่านค่าจำเป็นจาก Script Properties และโยน error ทันทีถ้ายังไม่ตั้งค่า
   */
  function getRequiredProperty(propertyName) {
    var value = PropertiesService.getScriptProperties().getProperty(propertyName);

    if (!value) {
      throw new Error('ยังไม่ได้ตั้งค่า Script Property: ' + propertyName);
    }

    return value;
  }

  /**
   * คืนค่า service account ที่เก็บเป็น JSON string ใน Script Properties
   */
  function getServiceAccountCredentials() {
    var rawJson = getRequiredProperty('SERVICE_ACCOUNT_JSON');
    return JSON.parse(rawJson);
  }

  /**
   * รวมค่าที่ใช้บ่อยไว้จุดเดียว เพื่อให้ไฟล์อื่นไม่ต้องรู้ชื่อ property โดยตรง
   */
  function getEnvironmentConfig() {
    return {
      firebaseProjectId: getRequiredProperty('FIREBASE_PROJECT_ID'),
      firebaseWebAppUrl: PropertiesService.getScriptProperties().getProperty('FIREBASE_WEB_APP_URL') || '',
      serviceAccount: getServiceAccountCredentials()
    };
  }

  return {
    getEnvironmentConfig: getEnvironmentConfig,
    getRequiredProperty: getRequiredProperty,
    getServiceAccountCredentials: getServiceAccountCredentials
  };
})();