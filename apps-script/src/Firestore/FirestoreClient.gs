var ReportGradeFirestoreClient = (function () {
  var OAUTH_AUDIENCE = 'https://oauth2.googleapis.com/token';
  var FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

  function base64UrlEncode(input) {
    return Utilities.base64EncodeWebSafe(input).replace(/=+$/g, '');
  }

  /**
   * สร้าง JWT สำหรับ service account แบบไม่พึ่งไลบรารีภายนอก เพื่อให้ Phase 1 setup ใช้งานได้ทันที
   */
  function createSignedJwt_(serviceAccount) {
    var nowInSeconds = Math.floor(Date.now() / 1000);
    var header = {
      alg: 'RS256',
      typ: 'JWT'
    };
    var payload = {
      iss: serviceAccount.client_email,
      scope: FIRESTORE_SCOPE,
      aud: OAUTH_AUDIENCE,
      exp: nowInSeconds + 3600,
      iat: nowInSeconds
    };
    var encodedHeader = base64UrlEncode(JSON.stringify(header));
    var encodedPayload = base64UrlEncode(JSON.stringify(payload));
    var unsignedToken = encodedHeader + '.' + encodedPayload;
    var signature = Utilities.computeRsaSha256Signature(unsignedToken, serviceAccount.private_key);

    return unsignedToken + '.' + Utilities.base64EncodeWebSafe(signature).replace(/=+$/g, '');
  }

  /**
   * ขอ access token จาก Google OAuth โดยใช้ JWT ของ service account
   */
  function getServiceAccountAccessToken_() {
    var serviceAccount = ReportGradeScriptProperties.getServiceAccountCredentials();
    var jwt = createSignedJwt_(serviceAccount);
    var response = UrlFetchApp.fetch(OAUTH_AUDIENCE, {
      method: 'post',
      payload: {
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt
      },
      muteHttpExceptions: true
    });
    var statusCode = response.getResponseCode();
    var rawBody = response.getContentText();

    if (statusCode !== 200) {
      throw new Error('ขอ access token ไม่สำเร็จ: HTTP ' + statusCode + ' ' + rawBody);
    }

    return JSON.parse(rawBody).access_token;
  }

  function getBaseUrl_() {
    var environmentConfig = ReportGradeScriptProperties.getEnvironmentConfig();
    return 'https://firestore.googleapis.com/v1/projects/' + environmentConfig.firebaseProjectId + '/databases/(default)/documents';
  }

  /**
   * เรียก Firestore REST แบบ service account สำหรับงานระบบที่ยังไม่มีผู้ใช้ปลายทางเป็นผู้ริเริ่ม
   */
  function request_(pathSuffix, options) {
    var accessToken = getServiceAccountAccessToken_();
    var requestOptions = options || {};
    var url = getBaseUrl_() + '/' + pathSuffix;
    var fetchOptions = {
      method: requestOptions.method || 'get',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + accessToken
      },
      muteHttpExceptions: true
    };

    if (requestOptions.payload) {
      fetchOptions.payload = JSON.stringify(requestOptions.payload);
    }

    var response = UrlFetchApp.fetch(url, fetchOptions);
    var statusCode = response.getResponseCode();
    var rawBody = response.getContentText();
    var body = rawBody ? JSON.parse(rawBody) : {};

    return {
      ok: statusCode >= 200 && statusCode < 300,
      statusCode: statusCode,
      body: body,
      rawBody: rawBody
    };
  }

  /**
   * ใช้ list endpoint กับ collection ที่ตั้งชื่อเฉพาะของ Phase 1 เพื่อทดสอบว่า Firestore REST ตอบกลับได้จริงแม้ collection จะยังว่าง
   */
  function listDocuments(collectionId, pageSize) {
    return request_(collectionId + '?pageSize=' + (pageSize || 1), {
      method: 'get'
    });
  }

  return {
    listDocuments: listDocuments,
    request: request_
  };
})();