# Condition Rings

ต้นแบบ Extension สำหรับ Owlbear Rodeo ที่วางไอคอนสถานะรอบ Token และเปิดคำอธิบายกฎภาษาไทยจากไอคอนบนแผนที่

## ลองในเบราว์เซอร์

ต้องใช้ Node.js 22.12 ขึ้นไป ติดตั้ง dependencies แล้วเปิดเซิร์ฟเวอร์จากโฟลเดอร์ที่มี `package.json`

```sh
npm install
npm run dev
```

เปิด [http://localhost:5173](http://localhost:5173) เพื่อเข้าเดโมด้วย Token ตัวอย่างจาก Icewind Dale ชี้หรือคลิกไอคอน ลาก Token ค้นหาสถานะ และใช้ปุ่ม `+` หรือ `−` ในแผงทางขวาเพื่อทดลอง

## ลองใน Owlbear Rodeo

1. เปิดเซิร์ฟเวอร์ค้างไว้ เพิ่ม Custom Extension ในโปรไฟล์ด้วย URL `http://localhost:5173/manifest.json` แล้วเปิดใช้ในห้องทดสอบ
2. เปิดฉากและเลือก Token เดี่ยวบนเลเยอร์ Character หรือ Mount จากนั้นกด **Condition Rings** ในเมนูของ Token หรือใช้ปุ่มลัดที่ปรากฏใกล้ Token ที่เลือก
3. ทั้ง GM และผู้เล่นใช้ `+` เพื่อเพิ่มสถานะและ `−` เพื่อเอาออก เปิดการ์ด Exhaustion เพื่อปรับระดับ 1–6 ผู้เล่นแก้ได้บนโทเคนที่มองเห็นและได้รับสิทธิ์ Update ของเลเยอร์ Character หรือ Mount ใน Player Permissions หากเปิด Owner Only ผู้เล่นจะแก้สถานะ Character ได้เฉพาะโทเคนของตนเอง ผู้เล่นยังอ่านรายละเอียดสถานะบนโทเคนที่มองเห็นได้ [คู่มือสิทธิ์ของ Owlbear Rodeo](https://docs.owlbear.rodeo/docs/permissions/)
4. ดับเบิลคลิกไอคอนสถานะบนแผนที่เพื่อเปิดการ์ดกฎ ใช้เมนู **Condition Rings** ของ Token เพื่อดูหรือแก้รายการทั้งหมด

## Deploy ด้วย GitHub และ Cloudflare Pages

สร้าง repository ว่างบน GitHub แล้ว push จากโฟลเดอร์ที่มี `package.json` และ `public/` ใช้ repository แบบ Private ได้ ส่วน URL ของ Extension ที่ Cloudflare สร้างขึ้นต้องเปิดให้ผู้เล่นและ Owlbear Rodeo โหลดได้โดยตรง

```sh
git init -b main
git add .
git commit -m "Initial Condition Rings release"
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

Pages ใช้ Node.js เวอร์ชันที่ระบุใน `.node-version` และ Vite จะคัดลอก `public/_headers` เข้า `dist` เพื่อให้ Owlbear Rodeo โหลด manifest และภาพไอคอนข้ามโดเมนได้ [คู่มือ Git integration ของ Cloudflare](https://developers.cloudflare.com/pages/get-started/git-integration/) · [การตั้งค่า headers](https://developers.cloudflare.com/pages/configuration/headers/)

เมื่อ deploy สำเร็จ ให้เปิด `https://<ชื่อโปรเจกต์>.pages.dev/manifest.json` แล้วตรวจว่าชื่อใน JSON เป็น `Condition Rings` จากนั้นใช้ URL นั้นใน **Profile → Add Extension** ของ Owlbear Rodeo และเปิดสวิตช์ Extension ในห้อง หากเคยเปิดฉบับ localhost ให้ปิดฉบับนั้นก่อนทดสอบ URL ของ Pages เพื่อให้มีเครื่องมือกับเมนูเพียงชุดเดียว [คู่มือติดตั้งของ Owlbear](https://docs.owlbear.rodeo/extensions/tutorial-hello-world/install-your-extension/)

## ขอบเขตต้นแบบ

- มี 78 รายการ รวม 15 Condition ของ D&D 2024, Concentration, ผลเวท, ความสามารถ และเครื่องหมายติดตามที่กำหนดได้ตามกติกาโต๊ะ รายการ Enhance Ability แบบแยกประเภทติดป้ายรุ่น 2014 ในคำอธิบาย
- ภาพในวงมาจากชุดไอคอนของ JinxShadow ใน dnd5e-status-icons วง Dead ใช้ภาพหัวกะโหลกของ Condition Rings เพราะชุดต้นทางอ้างถึงภาพของ Foundry โดยตรง [ชุดต้นทาง](https://github.com/orangetruth/dnd5e-status-icons)
- สถานะถูกเก็บไว้ใน metadata ของ Token โดย Extension ฝั่ง GM สร้างไอคอนเป็น Image Item ในเลเยอร์ Attachment ของ Scene ผู้เล่นในห้องเห็น Item เดียวกันเมื่อเข้าถึง URL ของรูปได้ เมื่อซ่อน Token ไอคอนจะซ่อนตาม แก้สถานะจากแผง Condition Rings เพื่อให้ Item ตรงกับสถานะของ Token
- ผู้ใช้เพิ่ม ลบ และปรับระดับเองระหว่างเล่น การเปลี่ยนสถานะไม่แก้ค่าสเตตัสและไม่คำนวณระยะเวลาของเวท
- สถานะของ Condition Markers และ Condition Rings เก็บแยกกัน

## อ้างอิง

ศึกษา Condition Markers ของ Keegan Bergman ซึ่งดูแลโดย Seamus Finlayson โดยเฉพาะการเปิดเมนูจาก Token การผูกไอคอน และการแปลงพิกัดจากภาพไปยังฉาก [Condition Markers](https://github.com/SeamusFinlayson/conditionmarkers) · [เครดิตกฎและภาพ](public/credits.txt) · [สัญญาอนุญาตซอฟต์แวร์ที่รวมใน build](public/third-party-notices.txt)
