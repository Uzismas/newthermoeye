# Dataset request emails (OCTA-500, ROSE with ROAD, and Siriraj)

Fill in the `<...>` parts, then send from your own email. All of them are for academic, non-commercial research only.
Updated 28 Dec 2026. Nothing has been sent. Which dataset to ask for first, and why: `docs/OCTA_DATASETS_TH.md`.
Keep downloaded data out of git (put it in `backend/train/data/`, which is ignored).

---

## 1. OCTA-500 (password for the IEEE DataPort files)

- Dataset page: https://ieee-dataport.org/open-access/octa-500 (log in to IEEE DataPort to download the zip files)
- Send to: chen2qiang@njust.edu.cn
- Subject (exact format required): `OCTA500: <school or organization>: <your full name>`

```
Dear Prof. Chen,

I am a high-school student at <school name>, <city>, Thailand, working on a science project
under the supervision of <teacher name>. Our project, "Eyezheimer", studies retinal OCTA
biomarkers (vessel density and foveal avascular zone area) that research has linked to
Alzheimer's disease.

Organization details: <school name, address, teacher name and email>
Main works: an OCTA vessel and FAZ segmentation model trained on 1,177 public images. On
held-out images it reaches a Dice of 0.846 for main vessels (250 images, including the
OCTA-500 en-face test images) and 0.817 for the FAZ (70 images).
Intended use: add your FAZ labels to training, and study normal vessel density and FAZ area by
age, for academic, non-commercial research only. We will cite your Medical Image Analysis 2024
paper and will not redistribute the data.

Could you please share the password for the OCTA-500 files?

Thank you very much,
<your full name>
<school name>
```

---

## 2. ROSE-1 with the group of each subject, and the ROAD and ROMCI sets

- First press "Request access" on https://zenodo.org/records/12775880 (the full ROSE set moved there; CC BY 4.0, restricted access).
- This email asks for what the public files do not contain: who had Alzheimer's disease.
- Send to: yitian.zhao@nimte.ac.cn (corresponding author of ROSE and of the 2024 dementia study)
- Subject: `ROSE and ROAD: <school or organization>: <your full name>: academic research`

```
Dear Prof. Zhao,

I am a high-school student at <school name>, Thailand, working on a science project under the
supervision of <teacher name>. We used the public ROSE-O images, together with other open
datasets, to train a model that outlines vessels and the foveal avascular zone (FAZ).

Organization details: <school name, address, teacher name and email>
Main works: vessel segmentation (Dice 0.846 on 250 held-out images; 0.743 on the 9 ROSE-O test
images, fine vessels included) and FAZ segmentation (Dice 0.899 on the same 9 images).
Intended use: academic, non-commercial research only. We will cite your papers and will not
redistribute the data.

We would like to ask for:
1. The group of each ROSE-1 subject (Alzheimer's disease or control), the age if available, and
   which ROSE-O images belong to which subject.
2. If de-identified data from "Early detection of dementia through retinal imaging and
   trustworthy AI" (npj Digital Medicine, 2024) can be shared: the superficial en-face images of
   the ROAD and ROMCI sets with group and age. Image-level measurements would already help us.

We would only test whether vessel density and FAZ area differ between the groups, with the
method fixed before we see the labels, and report the result whatever it is.

If a data use agreement or ethics approval is needed, our supervisor <teacher name> will sign it.

Thank you very much for considering our request,
<your full name>
<school name>
```

---

## 3. ศิริราช: ภาพ OCTA ของผู้ป่วยอัลไซเมอร์ MCI และคนปกติ

- บทความ: https://pmc.ncbi.nlm.nih.gov/articles/PMC11359009/ (Sensors 2024;24(16):5192) เขียนไว้ว่าขอข้อมูลได้จากผู้เขียนที่รับผิดชอบ
- ส่งถึง: atchanee.atc@mahidol.ac.th สำเนา chuchart.pi@kmitl.ac.th (ผู้เขียนที่รับผิดชอบทั้งสองคน)
- ควรให้ **ครูที่ปรึกษา** เป็นผู้ส่ง เพราะเป็นข้อมูลผู้ป่วย ต้องมีจริยธรรมการวิจัยและข้อตกลงใช้ข้อมูล
- หัวข้อ: `ขอความอนุเคราะห์ข้อมูล OCTA เพื่อโครงงานวิทยาศาสตร์: <ชื่อโรงเรียน>`

```
เรียน อาจารย์ผู้รับผิดชอบบทความ

ข้าพเจ้า <ชื่อครูที่ปรึกษา> ครูที่ปรึกษาโครงงานวิทยาศาสตร์ โรงเรียน<ชื่อโรงเรียน> ขอติดต่อในนามของ
นักเรียน <ชื่อ-นามสกุล> ซึ่งทำโครงงาน "Eyezheimer" ระบบวัดเส้นเลือดจอตาและบริเวณไร้เส้นเลือด
กลางจุดรับภาพ (FAZ) จากภาพ OCTA เพื่อการวิจัยเท่านั้น ไม่ใช่เครื่องมือวินิจฉัยโรค

โมเดลของนักเรียนเทรนจากภาพสาธารณะ 1,177 ภาพ และได้ค่า Dice 0.846 สำหรับเส้นเลือดหลัก (250 ภาพ)
และ 0.817 สำหรับ FAZ (70 ภาพ) บนภาพที่ไม่เคยใช้เทรน แต่ยังไม่เคยทดสอบกับผู้ที่ทราบผลวินิจฉัย

จากบทความ "Feature-Based Classification of Mild Cognitive Impairment and Alzheimer's Disease
Based on Optical Coherence Tomographic Angiographic Image" (Sensors, 2024) จึงขอเรียนถามว่า
1. สามารถขอใช้ภาพ OCTA ที่ลบข้อมูลระบุตัวตนแล้ว ทั้งชั้นผิวและชั้นลึก พร้อมกลุ่ม (AD, MCI, ปกติ)
   อายุ และขนาดสแกน ได้หรือไม่ และต้องดำเนินการด้านจริยธรรมและข้อตกลงใช้ข้อมูลอย่างไร
2. หากไม่สามารถส่งภาพออกนอกโรงพยาบาลได้ ทีมวิจัยพอจะรันโปรแกรมวัดของนักเรียนภายในโรงพยาบาล
   แล้วส่งกลับเฉพาะตัวเลขสรุปได้หรือไม่ โปรแกรมทำงานได้โดยไม่ต้องต่ออินเทอร์เน็ต

นักเรียนจะกำหนดวิธีวิเคราะห์ก่อนเห็นข้อมูล จับคู่อายุระหว่างกลุ่ม รายงานผลตามจริงแม้ไม่พบความต่าง
อ้างอิงบทความของท่าน และไม่เผยแพร่ข้อมูลต่อ

ขอแสดงความนับถือ
<ชื่อครูที่ปรึกษา> <ตำแหน่ง> <โรงเรียน> <อีเมล> <โทรศัพท์>
```
