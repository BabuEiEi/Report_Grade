import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.13.2/firebase-storage.js';

// ใช้ placeholder ชัดเจนเพื่อกันการ deploy โดยเผลอใช้ค่าจำลอง และช่วยให้หน้า Phase 1 อธิบายจุดที่ต้องเติมได้ตรงจุด
const firebaseWebConfig = Object.freeze({
    apiKey: 'แทนที่ด้วย-api-key-จริง',
    authDomain: 'report-grade-dev.firebaseapp.com',
    projectId: 'report-grade-dev',
    storageBucket: 'report-grade-dev.firebasestorage.app',
    messagingSenderId: 'แทนที่ด้วย-sender-id-จริง',
    appId: 'แทนที่ด้วย-app-id-จริง'
});

function containsPlaceholderValue(value) {
    return typeof value === 'string' && value.includes('แทนที่ด้วย');
}

export function getFirebaseConfigurationSummary() {
    return {
        projectId: firebaseWebConfig.projectId,
        authDomain: firebaseWebConfig.authDomain,
        storageBucket: firebaseWebConfig.storageBucket,
        isConfigured: !Object.values(firebaseWebConfig).some(containsPlaceholderValue)
    };
}

export function initializeFirebaseServices() {
    // ป้องกันการ initialize ซ้ำเมื่อมีการกดปุ่มตรวจหลายครั้งหรือ import module นี้จากหลายหน้าในอนาคต
    const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseWebConfig);

    return {
        app,
        auth: getAuth(app),
        firestore: getFirestore(app),
        storage: getStorage(app)
    };
}

export async function checkFirebaseInitialization() {
    const summary = getFirebaseConfigurationSummary();

    if (!summary.isConfigured) {
        return {
            ok: false,
            message: 'ยังไม่ได้แทนที่ค่า Firebase Web Config จริงในไฟล์ shared/js/firebase-config.js',
            enabledServices: []
        };
    }

    try {
        const services = initializeFirebaseServices();

        return {
            ok: true,
            message: 'เริ่มต้น Firebase App, Auth, Firestore และ Storage สำเร็จ',
            enabledServices: Object.keys(services).filter((serviceName) => serviceName !== 'app')
        };
    } catch (error) {
        return {
            ok: false,
            message: error.message || 'เริ่มต้น Firebase SDK ไม่สำเร็จ',
            enabledServices: []
        };
    }
}