// Ödəniş modulu.
// Sayt kart nömrəsini heç vaxt özü qəbul etmir: istifadəçi bankın / ödəniş sisteminin
// təhlükəsiz səhifəsinə yönləndirilir, ödəniş bitəndə sistem serverə təsdiq (callback) göndərir.
//
// İki rejim var:
//   PAYMENT_TEST=1   — sınaq rejimi: "Abunə ol" düyməsi ödənişsiz aktivləşdirir. YALNIZ yoxlama üçün!
//   provayder         — Payriff, Epoint, Kapital Bank, ABB və s. ilə müqavilə bağlayıb
//                       aşağıdakı create() və verify() funksiyalarını onların sənədlərinə görə doldurun.
'use strict';

const TEST = process.env.PAYMENT_TEST === '1';

/**
 * Ödəniş yaradır.
 * @param {{ref:string, amount:number, plan:string, user:object, successUrl:string, callbackUrl:string}} o
 * @returns {Promise<{url?:string, paid?:boolean, error?:string}>}
 *   url  — istifadəçini yönləndirmək üçün bankın ödəniş səhifəsi
 *   paid — dərhal ödənilmiş say (yalnız sınaq rejimi)
 */
async function create(o) {
  if (TEST) return { paid: true };

  // --- PROVAYDER İNTEQRASİYASI BURADA ---
  // Nümunə quruluş (dəqiq ünvan, sahə adları və imza qaydası provayderin sənədlərindədir):
  //
  // const r = await fetch(process.env.PAY_API_URL, {
  //   method: 'POST',
  //   headers: { 'Content-Type': 'application/json', Authorization: process.env.PAY_SECRET },
  //   body: JSON.stringify({
  //     amount: o.amount, currency: 'AZN', orderId: o.ref, description: 'AxtarTap abunəlik: ' + o.plan,
  //     approveURL: o.successUrl, cancelURL: o.successUrl.replace('#paid', '#plans'), callbackURL: o.callbackUrl,
  //   }),
  // });
  // const j = await r.json();
  // return { url: j.paymentUrl };

  return { error: 'Ödəniş sistemi hələ qoşulmayıb. Admin ilə əlaqə saxlayın.' };
}

/**
 * Bankdan gələn təsdiqi yoxlayır. İmzanı MÜTLƏQ yoxlayın, yoxsa saxta təsdiq göndərilə bilər.
 * @returns {Promise<{ref:string, paid:boolean} | null>}
 */
async function verify(body, req) {
  if (TEST) return null;
  // Nümunə:
  // if (!validSignature(body, process.env.PAY_SECRET)) return null;
  // return { ref: body.orderId, paid: body.status === 'APPROVED' };
  return null;
}

module.exports = { create, verify };
