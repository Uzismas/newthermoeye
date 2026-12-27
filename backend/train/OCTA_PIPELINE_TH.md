# Thermoeye OCTA pipeline

ไฟล์นี้เตรียม pipeline สำหรับการอ่านภาพ OCTA แบบ local โดยแยกเป็น 2 ส่วน:

1. การวัด vessel mask และ central non-vessel fraction (research proxy) จากภาพและ quality gate
2. โมเดลจำแนก Healthy/MCI/AD ซึ่งยังต้องใช้ข้อมูลที่มี label และสิทธิ์ใช้งาน

backend มี endpoint `POST /octa/analyze` แล้ว เมื่อ model artifact หายหรือโหลดไม่ได้จะคืน
`unavailable` พร้อมเหตุผลและ measurements เป็น null โดยไม่มี automatic fallback
`heuristic_research_baseline` ต้องเลือกด้วย `OCTA_SEGMENTATION_ENGINE` อย่างชัดเจนเท่านั้น
classification เป็น `indeterminate` เสมอ ไม่มี risk/confidence หรือ disease classifier
ดูสัญญาข้อมูลและการตรวจล่าสุดใน `docs/ANALYSIS_CONTRACT.md` และ `docs/ENGINEERING_REPORT.md`

## ฝึก vessel segmentation

ใช้ `train_octa_multi.py` ตัวเดียว (วิธีสั่งและกติกาแบ่งข้อมูลอยู่หัวไฟล์) สคริปต์รุ่นเก่าถูกลบแล้ว เพราะตัว export
เขียนทับโมเดลที่ใช้จริงด้วยโครงข่ายรุ่นเก่าได้ เมื่อได้โมเดลใหม่ ให้วัดด้วย `scripts/evaluate_benchmark.py` ก่อน
ถ้าไม่แย่กว่าเดิมจึงคัดลอกไป `backend/models/octa/` พร้อม model card แล้วรัน `scripts/sync_ai_backend.py`

สำหรับ ROSE-O ที่ดาวน์โหลดจาก Zenodo ให้แตกไฟล์และสร้าง metadata ด้วย:

```powershell
Expand-Archive -LiteralPath data\ROSE-O.zip -DestinationPath data\rose_o_raw
python prepare_rose_o_metadata.py --source-dir data\rose_o_raw --out-dir data\octa
python preflight_octa.py --data-dir data\octa
```

ตัวเตรียมข้อมูลเลือกภาพ SVC และ SCC vessel ground truth ซึ่งเป็นการจับคู่ภาพ/เส้นเลือดสำหรับ
vessel segmentation เท่านั้น โดยเก็บ published split ของ ROSE-O ไว้เป็น train 30 ภาพ และ test 9 ภาพ
เพื่อไม่ให้ test ปะปนกับการเลือกโมเดล เนื่องจาก archive ไม่ได้แจก subject mapping, `subject_id` ที่
สร้างขึ้นจึงเป็น image identifier ไม่ใช่รหัสผู้ป่วยและไม่อาจอ้างว่าเป็น subject-grouped split ได้

ทดสอบ runtime โดยไม่ต้องใช้ dataset: `backend\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"`

## ข้อมูลที่ต้องเตรียม

```text
backend/train/data/octa/
  images/
  vessel_masks/
  faz_masks/
  metadata.csv
```

`metadata.csv` ควรมีอย่างน้อย:

```text
subject_id,image_id,image_path,vessel_mask_path,faz_mask_path,group,device,scan_size
```

ค่า `group` ใช้ `healthy`, `mci`, หรือ `ad` และต้องแบ่ง train/validation/test ตาม
`subject_id` เท่านั้น

ROSE เหมาะสำหรับเริ่มฝึก vessel segmentation ส่วน OCTA-500 เหมาะสำหรับ pretraining
segmentation/retinal-layer แต่ไม่ใช่ AD label โดยอัตโนมัติ ต้องตรวจ license และสิทธิ์ใช้ข้อมูลก่อน

## เกณฑ์ก่อนเชื่อมเป็น clinical screening

- segmentation Dice/IoU จาก held-out subjects
- classifier AUROC, sensitivity, specificity, PPV/NPV และ calibration
- external test set จากอุปกรณ์หรือโรงพยาบาลอื่น
- subgroup analysis และ clinician review
- model card, versioned preprocessing และ audit trail

ห้ามนำ heuristic baseline หรือ literature AUC ไปใช้วินิจฉัยผู้ป่วย
