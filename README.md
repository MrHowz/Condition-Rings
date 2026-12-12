# Condition Rings

Extension สำหรับ Owlbear Rodeo ที่วางไอคอนสถานะและเอฟเฟกต์รอบโทเคน พร้อมเปิดคำอธิบายกฎภาษาไทยและจัดการสถานะได้โดยตรงจากแผนที่

## ลองในเบราว์เซอร์และรันชุดทดสอบ

ต้องใช้ Node.js 22 (LTS) ขึ้นไป ติดตั้ง dependencies แล้วเปิดเซิร์ฟเวอร์ทดสอบจากโฟลเดอร์ที่มี `package.json`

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
3. ทั้ง GM และผู้เล่นใช้ `+` เพื่อเพิ่มสถานะ, `−` เพื่อเอาออก, ปุ่ม `★` เพื่อปักหมุดสถานะที่ใช้บ่อยเฉพาะเครื่อง, และปุ่ม **ล้างทั้งหมด** (มีแถบ **เลิกทำ / Undo** 5 วินาที) พร้อมคีย์ลัด `Enter` ในช่องค้นหาเพื่อสลับรายการแรกและ `Esc` เพื่อปิดหน้าต่าง
4. ผู้เล่นแก้ได้บนโทเคนที่มองเห็นและได้รับสิทธิ์ Update ของเลเยอร์ Character หรือ Mount ใน Player Permissions หากเปิด Owner Only ผู้เล่นจะแก้สถานะ Character ได้เฉพาะโทเคนของตนเอง ผู้เล่นยังอ่านรายละเอียดสถานะบนโทเคนที่มองเห็นได้ [คู่มือสิทธิ์ของ Owlbear Rodeo](https://docs.owlbear.rodeo/docs/permissions/)
5. ดับเบิลคลิกไอคอนสถานะบนแผนที่เพื่อเปิดการ์ดกฎภาษาไทย ผู้ที่มีสิทธิ์แก้ไขสามารถกด **นำสถานะนี้ออก** หรือปรับระดับ **Exhaustion (1–6)** ได้จากบนการ์ดกฎทันที
6. กดปุ่ม **⚙** มุมบนขวาของแผงเพื่อปรับตั้งค่าเฉพาะเครื่อง ได้แก่ โหมดเอฟเฟกต์บนแผนที่ (**แอนิเมชัน / ภาพนิ่ง / ปิด** ซึ่งเคารพค่า `prefers-reduced-motion` ของระบบโดยอัตโนมัติ) และตัวเลือก **ซ่อนสถานะ Legacy 2014**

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

- มี 78 รายการ แบ่งหมวดหมู่ชัดเจน ได้แก่ 15 Condition ของ D&D 2024 + Concentration, เวท, ความสามารถ, ทอยเต๋า และเครื่องหมายติดตาม สำหรับชุด Enhance Ability ทั้ง 5 รายการหลักใช้กฎ 2024 ส่วน **Bear's Endurance**, **Cause of Fear** และ **Absorb Elements** ระบุเป็นรายการ Legacy 2014 ที่สามารถซ่อนได้จากเมนูตั้งค่า
- มีเอฟเฟกต์ภาพพิเศษ 5 สถานะ ได้แก่ **Heavenly Wings** (`radiant-soul`), **Hexblade's Curse**, **Restrained**, **Poisoned** และ **Frightened** โดยเรนเดอร์บน `OBR.scene.local` แยกตามเครื่องเพื่อลดภาระเครือข่าย ป้องกัน Undo Loop จากแอนิเมชัน และจัดลำดับชั้นภาพให้เอฟเฟกต์ (`aura` → `overlay`) อยู่ใต้ไอคอนสถานะเสมอ
- สถานะถูกเก็บไว้ใน metadata ของโทเคนเป็นแหล่งข้อมูลหลัก โดยไอคอนสถานะ (Condition Badges) สร้างเป็น Image Item บนเลเยอร์ Attachment ของ `OBR.scene.items` (รองรับ optimistic write จากผู้เล่นที่มีสิทธิ์ Attachment และให้ GM Writer คอยซิงก์ปรับให้ตรงกันเสมอ) เมื่อซ่อนโทเคน ไอคอนและเอฟเฟกต์จะซ่อนตาม
- ภาพในวงมาจากชุดไอคอนของ JinxShadow ใน dnd5e-status-icons วง Dead ใช้ภาพหัวกะโหลกของ Condition Rings เพราะชุดต้นทางอ้างถึงภาพของ Foundry โดยตรง [ชุดต้นทาง](https://github.com/orangetruth/dnd5e-status-icons)
- ผู้ใช้เพิ่ม ลบ และปรับระดับเองระหว่างเล่น การเปลี่ยนสถานะไม่แก้ค่าสเตตัสและไม่คำนวณระยะเวลาของเวท
- สถานะของ Condition Markers และ Condition Rings เก็บแยกกัน

## อ้างอิง

ศึกษา Condition Markers ของ Keegan Bergman ซึ่งดูแลโดย Seamus Finlayson โดยเฉพาะการเปิดเมนูจากโทเคน การผูกไอคอน และการแปลงพิกัดจากภาพไปยังฉาก [Condition Markers](https://github.com/SeamusFinlayson/conditionmarkers) · [เครดิตกฎและภาพ](public/credits.txt) · [สัญญาอนุญาตซอฟต์แวร์ที่รวมใน build](public/third-party-notices.txt)
