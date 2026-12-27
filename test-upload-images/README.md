# Upload test images

| Folder | What it is | Expected result |
| --- | --- | --- |
| `synthetic/` | 14 computer-drawn pictures, not patient data and not linked to any disease | Refused by the quality or content gate, no measurement |
| `real-octa/` | ROSE-O scans, local only (redistribution not confirmed) | Measured |
| `not-octa/` | Your own photos and other non-OCTA images, local only | Refused |

Check a folder without starting the website:

    backend\.venv\Scripts\python.exe scripts\check_octa_gate.py test-upload-images\synthetic

The app measures vessels and the FAZ. It does not detect Alzheimer's disease or any other disease.
