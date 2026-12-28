# ทำให้ AI ใช้ได้บนเว็บจริง (Vercel)

เว็บบน Vercel เรียก backend Python ที่รันโมเดล ONNX ถ้าไม่มี backend ให้เรียก เว็บจะขึ้น "Analysis unavailable" (ไม่สร้างตัวเลขปลอม)
ต้องตั้ง 2 ค่าในหน้า Vercel → โปรเจกต์ **teng1** → Settings → Environment Variables แล้วกด Redeploy:

| ชื่อ | ค่า |
| --- | --- |
| `THERMOEYE_LOCAL_INFERENCE_URL` | ที่อยู่ backend (ไม่มี `/` ท้าย) |
| `THERMOEYE_BACKEND_KEY` | รหัสลับ ต้องตรงกับที่ตั้งไว้ฝั่ง backend |

backend ตรวจรหัสนี้จากหัว `X-Thermoeye-Key` ทุกคำขอ `/octa/*` คนนอกที่ไม่มีรหัสได้ 401

## ทางที่ 1: ใช้คอมคุณเป็นเซิร์ฟเวอร์ชั่วคราว (ได้ผลวันนี้)

ข้อจำกัด: ใช้ได้เฉพาะตอนคอมเปิดและโปรแกรมรันอยู่ ที่อยู่เปลี่ยนทุกครั้งที่เปิดอุโมงค์ใหม่

1. สร้างรหัส (ไม่ต้องแชร์ที่ไหน): `backend\.venv\Scripts\python.exe -c "import secrets;print(secrets.token_hex(24))"`
2. เปิดโปรแกรมพร้อมรหัสใน PowerShell:
   ```powershell
   Set-Location D:\Themoeye\project\teng1
   $env:THERMOEYE_BACKEND_KEY = "<รหัสที่สร้าง>"
   .\scripts\local-demo.ps1 start
   ```
3. เปิดอุโมงค์ (ติดตั้ง cloudflared แล้ว) ในหน้าต่างอีกอัน:
   ```powershell
   & "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:8000
   ```
   จะได้ที่อยู่รูป `https://xxxx.trycloudflare.com` นำไปใส่ `THERMOEYE_LOCAL_INFERENCE_URL`
4. ตั้งสองค่าบน Vercel แล้ว Redeploy

## ทางที่ 2: Render (ที่เว็บจริงใช้อยู่)

Render สร้างจากที่เก็บโค้ดส่วนตัว `Uzismas/eyezheimer-ai` ไม่ใช่จากที่เก็บนี้ แต่ให้**แก้โค้ดที่ `backend/` ที่นี่ที่เดียว** แล้วคัดลอกไป:

1. `backend\.venv\Scripts\python.exe scripts\sync_ai_backend.py` (คัดลอกโค้ด โมเดล และ model card ไปที่ `D:\Themoeye\_downloads\eyezheimer-ai` แล้วบอกว่ามีอะไรเปลี่ยน ไม่ commit และไม่ push ให้)
2. ตรวจ แล้ว commit และ push ในโฟลเดอร์นั้น Render จะ deploy เอง

ข้อควรรู้: แผนฟรีจะหลับเมื่อไม่มีคนใช้ 15 นาที คำขอแรกหลังตื่นใช้เวลาราวหนึ่งนาที เว็บรอให้เอง

## ตรวจว่าใช้ได้

```bash
curl https://<ที่อยู่ backend>/readiness
```
ต้องได้ `"status":"ready"` แล้วลองอัปโหลดภาพจาก `test-upload-images/real-octa/` บนเว็บ

## สิ่งที่โมเดลทำได้จริง

- แบ่งเส้นเลือดหลักและหา FAZ ในภาพ OCTA แบบ en-face ขนาด 3 และ 6 mm คะแนนล่าสุดบน 320 ภาพที่ไม่เคยใช้เทรนอยู่ใน [PLAN_2026-12-27_TH.md](PLAN_2026-12-27_TH.md) ข้อ 2
- ภาพกว้างกว่า 6 mm อ่านเส้นเลือดได้ แต่ยังไม่ได้ทดสอบ FAZ
- ยังทำนายความเสี่ยงอัลไซเมอร์ไม่ได้ ต้องมีข้อมูลผู้ป่วยจริงที่ผ่านจริยธรรม
