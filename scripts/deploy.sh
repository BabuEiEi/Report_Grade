#!/usr/bin/env bash

set -euo pipefail

ENV_NAME="${1:-}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLASP_CONFIG_PATH="$ROOT_DIR/apps-script/.clasp.json"

if [[ "$ENV_NAME" != "dev" && "$ENV_NAME" != "prod" ]]; then
  echo "โปรดระบุ environment เป็น dev หรือ prod"
  exit 1
fi

if ! command -v clasp >/dev/null 2>&1; then
  echo "ไม่พบคำสั่ง clasp กรุณาติดตั้งก่อนใช้งาน deploy script"
  exit 1
fi

cd "$ROOT_DIR"

echo "สร้างไฟล์ CSS สำหรับ environment: $ENV_NAME"
npm run build:css

echo "สลับ Firebase alias เป็น $ENV_NAME"
npx firebase-tools use "$ENV_NAME"

echo "deploy Hosting, Firestore Rules และ Storage Rules"
npx firebase-tools deploy --only hosting,firestore:rules,storage

if grep -q '__แทนที่ด้วย-script-id-จริง__' "$CLASP_CONFIG_PATH"; then
  echo "ข้ามการ push Apps Script เพราะยังไม่ได้แทนที่ scriptId ใน apps-script/.clasp.json"
  exit 0
fi

echo "push โค้ด Apps Script"
(
  cd "$ROOT_DIR/apps-script"
  clasp push
)

echo "deploy สำหรับ $ENV_NAME เสร็จสิ้น"