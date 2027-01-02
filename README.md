# Condition Rings

Extension สำหรับ Owlbear Rodeo ที่วางไอคอนสถานะและเอฟเฟกต์รอบโทเคน พร้อมเปิดคำอธิบายกฎภาษาไทยและจัดการสถานะได้โดยตรงจากแผนที่

## ลองในเบราว์เซอร์และรันชุดทดสอบ

ใช้ Node.js 22.15 ขึ้นไปสำหรับชุดทดสอบ ติดตั้ง dependencies แล้วเปิดเซิร์ฟเวอร์ทดสอบจากโฟลเดอร์ที่มี `package.json`

```sh
npm install
npm run dev
```

เปิด [http://localhost:5173](http://localhost:5173) เพื่อเข้าเดโมด้วยโทเคนตัวอย่างจาก Icewind Dale ชี้หรือคลิกไอคอน ลากโทเคน ทดลองกรองหมวดหมู่ ปักหมุด ค้นหาสถานะ ปรับโหมดเอฟเฟกต์ (`⚙`) และทดสอบปุ่มล้างทั้งหมดพร้อมแถบ Undo

รันชุดทดสอบอัตโนมัติและบิลด์สำหรับ Deploy:

```sh
npm test
npm run build
```

## ลองใน Owlbear Rodeo

1. เปิดเซิร์ฟเวอร์ค้างไว้ เพิ่ม Custom Extension ในโปรไฟล์ด้วย URL `http://localhost:5173/manifest.json` แล้วเปิดใช้ในห้องทดสอบ
2. เปิดฉากและเลือกโทเคนเดี่ยวบนเลเยอร์ Character หรือ Mount จากนั้นกด **Condition Rings** ในเมนูของโทเคน หรือใช้ปุ่มลัดที่ปรากฏใกล้โทเคนที่เลือก
3. ใช้ **Compact List** เพื่ออ่านและแก้สถานะ หรือ **Icon Grid** เพื่อกดเพิ่มและถอดได้ทันที กดคลิกขวาหรือกดค้างบนไอคอนเพื่อดูรายละเอียดและปักหมุด ในช่องค้นหาใช้ลูกศรเลื่อนแล้วกด `Enter` กับรายการที่เน้น กด `Esc` เพื่อล้างคำค้นก่อนปิดหน้าต่าง
4. GM และ Player เพิ่ม ลบ ล้าง และย้อนสถานะได้กับ Character และ Mount ที่มองเห็น รวมถึงโทเคนของคนอื่น ทั้งแบบเดี่ยวและกลุ่ม ส่วนขยายส่งคำสั่งผ่านบัญชีผู้กด หาก Owlbear ปฏิเสธการบันทึก ระบบจะคืนค่าตามข้อมูลของฉาก
5. ดับเบิลคลิกไอคอนสถานะบนแผนที่เพื่อเปิดการ์ดกฎภาษาไทย ผู้ที่มีสิทธิ์แก้ไขสามารถกด **นำสถานะนี้ออก** หรือปรับระดับ **Exhaustion (1–6)** ได้จากบนการ์ดกฎทันที
6. กดปุ่ม **⚙** เพื่อเลือก **แอนิเมชัน / ภาพนิ่ง / ปิด** ทั้งหมดหรือแยกตามสถานะ การตั้งค่าเอฟเฟกต์เป็นของแต่ละเครื่อง ระบบเลือกภาพนิ่งเป็นค่าเริ่มต้นเมื่อเปิดการตั้งค่าลดการเคลื่อนไหว ส่วนขนาด ช่องไฟ ระยะจากโทเคน และตำแหน่งเริ่มเรียงไอคอนเป็นการตั้งค่าเฉพาะแต่ละคนในเบราว์เซอร์นี้ มีผลทุกห้องโดยไม่กระทบผู้เล่นคนอื่น
7. เมื่อเลือกหลายโทเคน แผงจะแสดงจำนวนที่แก้ได้ตามสิทธิ์ กดสถานะที่ติดบางตัวเพื่อเติมให้ครบ ล้างหลายตัวต้องยืนยัน และมีเวลา 5 วินาทีให้ย้อนการแก้แบบกลุ่มหรือการล้างทั้งหมด

## Deploy ด้วย GitHub และ Cloudflare Pages

สร้าง repository ว่างบน GitHub แล้ว push จากโฟลเดอร์ที่มี `package.json` และ `public/` ใช้ repository แบบ Private ได้ ส่วน URL ของ Extension ที่ Cloudflare สร้างขึ้นต้องเปิดให้ผู้เล่นและ Owlbear Rodeo โหลดได้โดยตรง

```sh
git init -b main
git add .
git commit -m "Condition Rings release"
git remote add origin https://github.com/YOUR-USERNAME/condition-rings.git
git push -u origin main
```

ใน Cloudflare ไปที่ **Workers & Pages → Create application → Continue to Pages → Import an existing Git repository** เลือก GitHub และ repository ของโปรเจกต์ ถ้าระบบขอสิทธิ์ ให้เลือกเฉพาะ repository `condition-rings` ได้

| ค่าใน Cloudflare Pages | ค่าที่ใช้ |
| --- | --- |
| Production branch | `main` |
| Framework preset | `None` |
| Root directory | เว้นว่างเมื่อ `package.json` อยู่ที่ root ของ repository |
| Build command | `npm run build` |
| Build output directory | `dist` |

Pages ใช้ Node.js 22 ตามที่ระบุใน `.node-version` และ Vite จะคัดลอก `public/_headers` เข้า `dist` เพื่อกำหนด CORS, Cache-Control และ Security Headers ที่จำเป็นสำหรับ Owlbear Rodeo [คู่มือ Git integration ของ Cloudflare](https://developers.cloudflare.com/pages/get-started/git-integration/) · [การตั้งค่า headers](https://developers.cloudflare.com/pages/configuration/headers/)

เมื่อ deploy สำเร็จ ให้เปิด `https://<ชื่อโปรเจกต์>.pages.dev/manifest.json` แล้วตรวจว่าชื่อใน JSON เป็น `Condition Rings` จากนั้นใช้ URL นั้นใน **Profile → Add Extension** ของ Owlbear Rodeo และเปิดสวิตช์ Extension ในห้อง หากเคยเปิดฉบับ localhost ให้ปิดฉบับนั้นก่อนทดสอบ URL ของ Pages เพื่อให้มีเครื่องมือกับเมนูเพียงชุดเดียว [คู่มือติดตั้งของ Owlbear](https://docs.owlbear.rodeo/extensions/tutorial-hello-world/install-your-extension/)

## สถาปัตยกรรมและขอบเขต

- มี 79 รายการ ครอบคลุม 15 Condition ของ D&D 2024, Concentration, เวท, ความสามารถ, การทอยเต๋า และเครื่องหมายติดตาม
- ตัวเลือก **ซ่อนเนื้อหา Legacy** ซ่อนเฉพาะ **Bear’s Endurance** จาก Enhance Ability ฉบับปี 2014 หากติดอยู่บนโทเคนแล้วจะยังแสดงให้ถอดได้ ส่วน **Cause Fear** และ **Absorb Elements** ยังค้นหาได้ตามปกติ
- **Shifted** อ้างอิง Shifter ฉบับปี 2025 ส่วน **Ancestral Protectors** (2017) และ **Spiritual Protectors** (2026) แยกเป็นคนละรายการ เพื่อให้เลือกใช้ผลตามคลาสย่อยของตัวละครได้
- มีเอฟเฟกต์แอนิเมชัน 13 สถานะ ได้แก่ **Heavenly Wings**, **Hexblade’s Curse**, **Concentration**, **Restrained**, **Poisoned**, **Frightened**, **Stunned**, **Paralyzed**, **Invisible**, **Grappled**, **Charmed**, **Unconscious** และ **Dead** ส่วน **Blinded** มีเอฟเฟกต์ภาพนิ่ง เอฟเฟกต์แสดงแยกตามเครื่อง และการปิดเอฟเฟกต์ยังเก็บไอคอนสถานะไว้บนแผนที่
- สถานะถูกเก็บไว้ใน metadata ของโทเคนเป็นแหล่งข้อมูลหลัก โดยไอคอนสถานะ (Condition Badges) และเอฟเฟกต์สร้างเป็น local item ใน `OBR.scene.local` ของแต่ละเครื่องตามการตั้งค่าขนาด/ตำแหน่งไอคอนและโหมดเอฟเฟกต์ของแต่ละคน (และเมื่อ GM เปิดฉากเก่าที่ยังมีไอคอนแชร์เดิมใน `OBR.scene.items` ระบบจะลบไอคอนแชร์เก่าออกให้อัตโนมัติ) เมื่อซ่อนโทเคน ไอคอนและเอฟเฟกต์จะซ่อนตามสำหรับผู้เล่น
- ภาพในวงมาจากชุดไอคอนของ JinxShadow ใน dnd5e-status-icons วง Dead ใช้ภาพหัวกะโหลกของ Condition Rings เพราะชุดต้นทางอ้างถึงภาพของ Foundry โดยตรง [ชุดต้นทาง](https://github.com/orangetruth/dnd5e-status-icons)
- ผู้ใช้เพิ่ม ลบ และปรับระดับเองระหว่างเล่น การเปลี่ยนสถานะไม่แก้ค่าสเตตัสและไม่คำนวณระยะเวลาของเวท
- ตั้งแต่ 1.2.2 หากหลายคนแก้โทเคนเดียวกันพร้อมกัน แต่ละเครื่องจะตรวจการเขียนทับภายใน 6 วินาทีและลองรวมการแก้ไขที่ตกหล่นได้สูงสุด 3 ครั้ง โดยอ้างอิงรหัสการแก้ไขก่อนหน้า 12 รายการ ทุกคนควรใช้ส่วนขยายรุ่นเดียวกันเพื่อให้ตรวจสอบได้ครบ
- สถานะของ Condition Markers และ Condition Rings เก็บแยกกัน

## อ้างอิง

ศึกษา Condition Markers ของ Keegan Bergman ซึ่งดูแลโดย Seamus Finlayson โดยเฉพาะการเปิดเมนูจากโทเคน การผูกไอคอน และการแปลงพิกัดจากภาพไปยังฉาก [Condition Markers](https://github.com/SeamusFinlayson/conditionmarkers) · [เครดิตกฎและภาพ](public/credits.txt) · [สัญญาอนุญาตซอฟต์แวร์ที่รวมใน build](public/third-party-notices.txt)
