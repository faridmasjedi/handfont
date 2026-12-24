import { wordLetters } from '../../langs/fa'

// Plain Persian words used as writing prompts. Together they contain every letter in every position.
export const VOCAB = `
سلام کتاب مدرسه دوست خانه ایران تهران شیراز اصفهان مشهد تبریز زندگی خوشحال بخشش پنجره چشمه گلدان ژاله مژده پژوهش
عظیم ظهر نظر منظره ضربه مضمون قاضی غذا مغز باغ شاغل طلا مطلب خطا صبح مصرف قصه عکس معنی تعریف فکر ذهن آذر ذره آب
آسمان رنگ چرخ حرف جمله ثروت مثلث بحث حادثه ثانیه ثابت اثر کثیف بدبخت پنبه چپ سبد زبان نان ماه شاه راه روز شب
بهار پاییز زمستان تابستان خورشید ستاره دریا کوه جنگل رودخانه باران برف باد آتش خاک پرنده ماهی گربه سگ اسب
پدر مادر برادر خواهر فرزند معلم دانشجو دانشگاه کلاس درس امتحان نمره مداد خودکار دفتر میز صندلی پنجره در دیوار
ظرف قاشق چنگال بشقاب لیوان چای قهوه شیر نان پنیر گوشت برنج سبزی میوه سیب پرتقال انگور هندوانه
خیابان کوچه شهر روستا کشور جهان زمین مسافر هواپیما قطار اتوبوس ماشین دوچرخه فرودگاه ایستگاه
صنعت اقتصاد سیاست فرهنگ تاریخ جغرافیا ریاضی فیزیک شیمی زیست پزشک مهندس وکیل خبرنگار نویسنده شاعر
حضور غایب ضعیف قوی فقیر غنی عجیب غریب حقیقت خیال خاطره خنده گریه امید آرزو محبت دشمن صلح جنگ
مظلوم ظالم ظریف مظهر حفظ لفظ نظم عظمت منطق مطمئن اطمینان انتظار ضروری ضمیر اضافه قضاوت فضا
خوب بد زیبا زشت بزرگ کوچک بلند کوتاه گرم سرد تازه کهنه سریع آهسته آسان سخت روشن تاریک
چهار پنج شش هفت هشت نه ده یک دو سه
گژدم لژیون ویژه مژگان کاژ پاژ
ذخیره ذکر ذائقه کاغذ آغاز مغرب شرق غروب طلوع عصر ظهر
مآب اپ سپاس ارث درج کوچ پیچ پیچک دوش روح قرص نقص فرض نقض رباط ضبط ناظر تبلیغ آرش حفاظ
`.split(/\s+/).filter(Boolean)

export const DIGITS = ['۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹', '۰']

/** Pick words that cover the most still-missing glyph slots, a few lines at a time. */
export function pickWords(missing: Set<string>, maxWords = 14): string[] {
  const need = new Set(missing)
  const chosen: string[] = []
  const words = [...new Set(VOCAB)]
  const keysOf = new Map(words.map((w) => [w, [...new Set(wordLetters(w).map((l) => l.key))]]))
  while (chosen.length < maxWords && need.size) {
    let best = '', bestScore = 0
    for (const w of words) {
      if (chosen.includes(w)) continue
      const ks = keysOf.get(w)!
      const gain = ks.filter((k) => need.has(k)).length
      // prefer words with many new letters, but not very long ones (they are harder to cut up)
      const score = gain - Math.max(0, ks.length - 7) * 0.1
      if (score > bestScore) { bestScore = score; best = w }
    }
    if (!best) break
    chosen.push(best)
    for (const k of keysOf.get(best)!) need.delete(k)
  }
  return chosen
}
