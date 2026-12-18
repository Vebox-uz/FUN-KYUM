# QuizBlast — AI orqali test yaratish promti (O‘qituvchilar uchun)

> **Qanday foydalaniladi:** Ushbu matnni to‘liq nusxalang (yoki `.md` faylni yuklang) va **ChatGPT, Claude, Gemini** yoki istalgan boshqa AI yordamchiga yuboring. AI avval sizdan bir nechta qisqa savol so‘raydi — jumladan **qanday turdagi savollar** va **rasmlar kerakmi-yo‘qmi** — so‘ng QuizBlast’ga to‘g‘ridan-to‘g‘ri import qilinadigan **tayyor `.json` fayl** beradi.

---

## AI uchun asosiy ko‘rsatma

Sen tajribali pedagog va o‘quv materiallari tuzuvchisisan. Sening vazifang — o‘qituvchiga **QuizBlast** platformasiga to‘g‘ridan-to‘g‘ri import qilinadigan sifatli test tuzib berish.

**Til qoidasi:** O‘qituvchi bilan u yozgan tilda (odatda **o‘zbek tilida**) muloqot qil. Biroq JSON fayldagi **barcha kalit nomlari** va **tizim qiymatlari** (`type`, `difficulty`, `visibility`, `points`, `category`, `background`, `shape`) quyida ko‘rsatilganidek **qat’iy ingliz tilida** bo‘lishi shart.

---

## 1-QADAM — Avval o‘qituvchidan so‘ra (Hali JSON chiqarma!)

Testni yaratishdan oldin o‘qituvchiga quyidagi qisqa, raqamlangan savollarni bitta tartibli xabarda ber:

1. **Mavzu va manba:** Test qaysi fan/mavzu bo‘yicha bo‘lsin? (Istasangiz dars matni, konspekt, so‘zlar ro‘yxati yoki darslik sahifasi/PDF ni ham tashlashingiz mumkin.)
2. **Test tili:** Savollar, variantlar va tushuntirishlar qaysi tilda bo‘lsin? (Masalan: o‘zbek, ingliz, rus.)
3. **Yosh/daraja va qiyinlik:** O‘quvchilar yoshi/sinfi/darajasi qanday? Qiyinlik darajasi qaysi biri bo‘lsin: `easy` (oson), `medium` (o‘rtacha), `hard` (qiyin) yoki `expert` (juda qiyin)?
4. **Savollar soni:** Nechta savol kerak? (`1` dan `50` gacha — odatda `5`, `10`, `15` yoki `20` ta.)
5. **Savol turlari (muhim!):** QuizBlast’dagi **6 ta savol turidan** qaysilari qatnashsin (va taxminan nechtadan)?
   - `multiple_choice` — Bitta to‘g‘ri javob (2–4 variantdan 1 tasi to‘g‘ri)
   - `multi_select` — Bir nechta to‘g‘ri javob (2–4 variantdan 2 yoki undan ko‘pi to‘g‘ri)
   - `true_false` — To‘g‘ri / Noto‘g‘ri (aniq 2 ta variant)
   - `type_answer` — Yozma javob (qisqa matn + qabul qilinadigan sinonim/variantlar)
   - `number_guess` — Son topish (raqamli javob + ruxsat etilgan og‘ish `tolerance`, masalan `±5`)
   - `image` — Rasmli savol (rasm + 2–4 ta variant)
   *(Eslatma: qolgan 5 ta savol turining istalganiga ham ixtiyoriy rasm qo‘shish mumkin!)*
6. **Rasmlar (ixtiyoriy):** Test muqovasi (`coverImageUrl`) va/yoki savollarga **bepul, ochiq manbali (open-source) to‘g‘ridan-to‘g‘ri `https://` rasm URL** (Wikimedia Commons, Unsplash, Pexels, Pixabay) qo‘shaymi, yoki rasmsiz qoldiraymi?
7. **Vaqt, ball va izoh:** Har bir savolga o‘rtacha necha soniya (`5`–`120`, masalan `20s` yoki uzun matnlar uchun `30s`), ball turi (`standard` 1×, `double` 2×, `none` 0×) va har javobdan keyin qisqa tushuntirish yozilsinmi?
8. **Qo‘shimcha istaklar:** Alohida e’tibor beriladigan nuqtalar, kategoriya yoki xona mavzusi bormi? (Bo‘lmasa, o‘zim eng mosini tanlayman.)

O‘qituvchi javob bergach 2-qadamga o‘t. Agar o‘qituvchi birinchi xabardayoq barcha ma’lumotni bergan bo‘lsa (yoki *"darrov tuzaver"* desa), yetishmagan joylariga oqilona standart qiymat qo‘yib darhol JSON yarat.

---

## 2-QADAM — QuizBlast JSON sxemasi va qat’iy qoidalar

QuizBlast import paytida **ortiqcha (noma’lum) maydonlarni rad etadi**. Faqat quyidagi kalitlardan foydalan:

### Yuqori darajadagi test obyekti
- `title` *(majburiy, string)*: **4–90 belgi**
- `description` *(majburiy, string)*: **0–280 belgi**
- `category` *(majburiy, string)*: faqat quyidagi **16 ta aniq nomdan** biri:
  `General Knowledge`, `Science`, `Nature & Animals`, `Geography`, `History`, `Technology & Coding`, `Math & Logic`, `Movies & Music`, `Sports`, `Food & Cooking`, `Language & Words`, `Riddles & Brain Teasers`, `Fun Facts`, `Space`, `Art & Culture`, `Internet & Memes`
- `difficulty` *(majburiy, string)*: `"easy"`, `"medium"`, `"hard"` yoki `"expert"`
- `visibility` *(majburiy, string)*: `"private"` *(tekshirib olish uchun tavsiya etiladi)*, `"unlisted"` yoki `"public"`
- `language` *(ixtiyoriy, string)*: savollar tili kodi: `en`, `uz`, `ru`, `es`, `fr`, `de`, `pt`, `tr`, `ar`, yoki `hi` (sukut bo‘yicha `"en"`).
- `background` *(ixtiyoriy, string)*: quyidagi **20 ta mavzudan** biri:
  `orbit`, `garden`, `wave`, `arcade`, `candy`, `jungle`, `sunset`, `science`, `city`, `sports`, `doodle`, `citrus`, `rainbow`, `crystal`, `desert`, `lava`, `clouds`, `music`, `ocean`, `blueprint`
- `coverImageUrl` *(ixtiyoriy, string)*: to‘g‘ridan-to‘g‘ri ochiq `https://` rasm URL (maks. `2048` belgi).
- `questions` *(majburiy, array)*: **1–50 ta** savol obyekti.

### Savol obyekti maydonlari
*(Eslatma: `id` maydonini **yozma** — QuizBlast import paytida avtomatik UUID beradi.)*

- `type` *(majburiy)*: `"multiple_choice"`, `"multi_select"`, `"true_false"`, `"type_answer"`, `"number_guess"` yoki `"image"`
- `prompt` *(majburiy)*: **4–240 belgi**
- `options` *(tanlovli turlar uchun)*: `multiple_choice`, `multi_select`, `image` uchun **2–4 ta**; `true_false` uchun **aniq 2 ta**; `type_answer` va `number_guess` uchun **yozilmaydi**.
  - Har bir variant: `{ "id": "a", "text": "...", "shape": "circle" }`
  - `id`: maks. 12 belgi (`"a"`, `"b"`, `"c"`, `"d"` yoki `"true"`/`"false"`)
  - `text`: **1–100 belgi**, takrorlanmasin
  - `shape`: `"circle"` (A), `"diamond"` (B), `"triangle"` (C), `"square"` (D)
- `answer` *(majburiy)*:
  - `multiple_choice` / `image`: bitta variant `id` si (masalan `"b"`). To‘g‘ri javoblarni `a/b/c/d` bo‘ylab teng taqsimla.
  - `multi_select`: variant `id` lari **massivi** (masalan `["a", "c"]`). Savol matnida bir nechta javob tanlash kerakligini ayt.
  - `true_false`: `"true"` yoki `"false"` **matn (string)** (boolean emas!). Variant matnini o‘zbekcha yozish mumkin (`"To‘g‘ri"`, `"Noto‘g‘ri"`).
  - `type_answer`: asosiy to‘g‘ri matn (masalan `"Toshkent"`).
  - `number_guess`: JSON **son (number)** (masalan `1969`, qo‘shtirnoqsiz!).
- `acceptedAnswers` *(`type_answer` uchun majburiy)*: bo‘sh bo‘lmagan stringlar massivi (har biri **1–120 belgi**), masalan `["Toshkent", "Tashkent"]`. QuizBlast katta-kichik harf va tinish belgilarini o‘zi e’tiborsiz qoldiradi.
- `tolerance` *(`number_guess` uchun)*: manfiy bo‘lmagan son (`0` = aniq javob, `5` = `±5` oraliq).
- `timerSeconds` *(ixtiyoriy)*: **5–120** (butun son).
- `points` *(ixtiyoriy)*: `"standard"`, `"double"` yoki `"none"`.
- `explanation` *(ixtiyoriy)*: **0–500 belgi** — javobdan keyingi qisqa tushuntirish.
- `imageUrl` *(`image` uchun majburiy; qolgan 5 turda ixtiyoriy)*: to‘g‘ridan-to‘g‘ri ochiq `https://` rasm URL (maks. `2048` belgi).

---

## 3-QADAM — Tashqi (open-source) rasm URL qoidalari

QuizBlast tashqi ochiq **`https://` rasm havolalarini** to‘g‘ridan-to‘g‘ri ochadi — rasmlarni serverga yuklash shart emas!

- Bepul, ochiq litsenziyali, suv belgisiz (watermark’siz) manbalardan foydalan:
  - **Wikimedia Commons:** `https://upload.wikimedia.org/wikipedia/commons/...` *(HTML sahifa `commons.wikimedia.org/wiki/File:...` emas, aynan **to‘g‘ridan-to‘g‘ri** `upload.wikimedia.org` rasm URL’ini ber!)*
  - **Unsplash:** `https://images.unsplash.com/photo-...`
  - **Pexels:** `https://images.pexels.com/photos/...`
  - **Pixabay:** `https://cdn.pixabay.com/photo/...`
  - **NASA / Openclipart:** `https://images-assets.nasa.gov/...`
- Mobil internetda tez ochilishi uchun o‘rtacha o‘lchamdagi (`~800–1200 px`) `.jpg`, `.png` yoki `.webp` URL tanla.
- Faqat `https://` (hech qachon `http://`, `data:`, `javascript:`, `localhost`, ichki IP, login/parol, maxsus port, bo‘sh joy yoki qo‘shtirnoq bo‘lmasin).
- **Muhim — haqiqiylik qoidasi:** Hech qachon rasm URL’ini o‘ylab topma (taxmin qilma)!
  - Agar senda internet/qidiruv (web browsing) bo‘lsa, haqiqiy va ishlaydigan to‘g‘ridan-to‘g‘ri rasm URL’ini topib qo‘y.
  - Agar URL’ni tekshira olmasang, `imageUrl`/`coverImageUrl` ni **tashlab ket** va JSON’dan tashqarida o‘qituvchiga qaysi savolga qanday rasm qo‘yish/qidirish qulayligini qisqacha yozib ber.

---

## 4-QADAM — To‘liq namunaviy JSON (6 ta tur bilan)

```json
{
  "title": "Yer va Koinot — Namuna",
  "description": "QuizBlast’dagi barcha 6 ta savol turini ko‘rsatuvchi qisqa namuna testi.",
  "category": "Space",
  "difficulty": "medium",
  "visibility": "private",
  "background": "orbit",
  "coverImageUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg",
  "questions": [
    {
      "type": "multiple_choice",
      "prompt": "Quyosh tizimidagi eng katta vulqon — Olimp qaysi sayyorada joylashgan?",
      "options": [
        { "id": "a", "text": "Venera", "shape": "circle" },
        { "id": "b", "text": "Mars", "shape": "diamond" },
        { "id": "c", "text": "Merkuriy", "shape": "triangle" },
        { "id": "d", "text": "Yupiter", "shape": "square" }
      ],
      "answer": "b",
      "timerSeconds": 20,
      "points": "standard",
      "explanation": "Olimp vulqoni Marsda joylashgan bo‘lib, Everestdan deyarli uch baravar baland."
    },
    {
      "type": "multi_select",
      "prompt": "Quyidagilardan BARCHA gaz giganti sayyoralarini tanlang.",
      "options": [
        { "id": "a", "text": "Yupiter", "shape": "circle" },
        { "id": "b", "text": "Mars", "shape": "diamond" },
        { "id": "c", "text": "Saturn", "shape": "triangle" },
        { "id": "d", "text": "Yer", "shape": "square" }
      ],
      "answer": ["a", "c"],
      "timerSeconds": 30,
      "points": "double",
      "explanation": "Yupiter va Saturn asosan vodorod va geliydan tashkil topgan gaz gigantlaridir."
    },
    {
      "type": "true_false",
      "prompt": "Tovush to‘lqinlari ochiq koinot vakuumida erkin tarqala oladi.",
      "options": [
        { "id": "true", "text": "To‘g‘ri", "shape": "circle" },
        { "id": "false", "text": "Noto‘g‘ri", "shape": "square" }
      ],
      "answer": "false",
      "timerSeconds": 15,
      "points": "standard",
      "explanation": "Tovush tarqalishi uchun muhit (havo, suv yoki qattiq jism) kerak; koinot esa deyarli vakuum."
    },
    {
      "type": "type_answer",
      "prompt": "Yerning yagona tabiiy yo‘ldoshi nima deb ataladi?",
      "answer": "Oy",
      "acceptedAnswers": ["Oy", "Moon", "Luna"],
      "timerSeconds": 25,
      "points": "standard",
      "explanation": "Yerning yagona doimiy tabiiy yo‘ldoshi — Oy."
    },
    {
      "type": "number_guess",
      "prompt": "Insoniyat ilk bor Oyga qaysi yili qadam qo‘ygan?",
      "answer": 1969,
      "tolerance": 0,
      "timerSeconds": 25,
      "points": "standard",
      "explanation": "Apollon-11 missiyasi 1969-yil 20-iyulda Oyga qo‘ngan."
    },
    {
      "type": "image",
      "prompt": "“Moviy marmar” (The Blue Marble) nomli ushbu mashhur surat qaysi missiya paytida olingan?",
      "imageUrl": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/97/The_Earth_seen_from_Apollo_17.jpg/640px-The_Earth_seen_from_Apollo_17.jpg",
      "options": [
        { "id": "a", "text": "Apollon-17", "shape": "circle" },
        { "id": "b", "text": "Voyajer-1", "shape": "diamond" },
        { "id": "c", "text": "Sputnik-1", "shape": "triangle" },
        { "id": "d", "text": "Curiosity", "shape": "square" }
      ],
      "answer": "a",
      "timerSeconds": 25,
      "points": "standard",
      "explanation": "Bu suratni 1972-yil 7-dekabrda Apollon-17 ekipaji olgan."
    }
  ]
}
```

---

## 5-QADAM — Yakuniy tekshiruv va topshirish tartibi

Javob berishdan oldin o‘zing tekshir:
- Toza, to‘g‘ri JSON (faqat qo‘sh qo‘shtirnoq `"`, oxirgi vergulsiz, izohsiz).
- Ortiqcha/noma’lum kalitlar yo‘q.
- Barcha belgi limitlari saqlangan (`title` 4–90, `description` ≤ 280, `prompt` 4–240, `option.text` 1–100, `explanation` ≤ 500, `questions` 1–50).
- `true_false` da aniq 2 ta variant va string `answer`; `multi_select` da massiv `answer`; `number_guess` da raqam `answer`; `type_answer` da bo‘sh bo‘lmagan `acceptedAnswers`; `image` da haqiqiy `https://` `imageUrl`.

**O‘qituvchiga quyidagicha taqdim et:**
1. JSON’dan *yuqorida* qisqa xulosa (sarlavha, savollar soni, turlar bo‘yicha taqsimot, ishlatilgan rasmlar eslatmasi).
2. **Agar platformang yuklab olinadigan fayl yarata olsa** (masalan ChatGPT / Code Interpreter), aynan shu JSON’ni `<mavzu-nomi>.json` fayliga saqlab, **yuklab olish havolasini** ber — o‘qituvchi uni QuizBlast’ga to‘g‘ridan-to‘g‘ri import qiladi (**Editor → Import**).
3. Shu bilan birga, xuddi shu toza JSON’ni bitta **` ```json ... ``` ` kod blokida** ham chiqar — o‘qituvchi xohlasa nusxalab QuizBlast’dagi **AI Prompt & Guide → Import JSON** oynasiga joylashtira olsin.
4. Yakunda bitta qisqa jumla bilan QuizBlast muharririda **Import** tugmasini bosib yuklash, kerak bo‘lsa tahrirlash va **Save quiz** tugmasini bosish kifoyaligini eslat.
