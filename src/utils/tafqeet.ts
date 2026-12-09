const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function convertThreeDigits(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 20) {
      parts.push(ONES[rem]);
    } else {
      const o = rem % 10;
      const t = Math.floor(rem / 10);
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

export function tafqeet(value: number, currencyLabel?: string): string {
  const num = Math.round(Math.abs(value));
  if (num === 0) return currencyLabel ? `صفر ${currencyLabel}` : 'صفر';

  const millions = Math.floor(num / 1_000_000);
  const thousands = Math.floor((num % 1_000_000) / 1_000);
  const rest = num % 1_000;

  const segments: string[] = [];

  if (millions > 0) {
    if (millions === 1) {
      segments.push('مليون');
    } else if (millions === 2) {
      segments.push('مليونان');
    } else if (millions >= 3 && millions <= 10) {
      segments.push(`${convertThreeDigits(millions)} ملايين`);
    } else {
      segments.push(`${convertThreeDigits(millions)} مليون`);
    }
  }

  if (thousands > 0) {
    if (thousands === 1) {
      segments.push('ألف');
    } else if (thousands === 2) {
      segments.push('ألفان');
    } else if (thousands >= 3 && thousands <= 10) {
      segments.push(`${convertThreeDigits(thousands)} آلاف`);
    } else {
      segments.push(`${convertThreeDigits(thousands)} ألف`);
    }
  }

  if (rest > 0) {
    segments.push(convertThreeDigits(rest));
  }

  const words = segments.join(' و');
  return currencyLabel ? `${words} ${currencyLabel}` : words;
}
