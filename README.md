# AxtarTap — elan və xidmət saytı

Usta xidmətləri, evakuator, maşın satışı, geyim satışı, əmlak və başqa elanlar üçün sayt.
Telefonda tətbiq kimi işləyir: brauzerdə "Ana ekrana əlavə et" seçəndə öz ikonu ilə açılır.

## Nələr var
- 16 kateqoriya və hər birində alt bölmələr, axtarış, şəhər filtri, sıralama
- Qeydiyyat, giriş, şəxsi kabinet, seçilmiş elanlar
- Şəkilli elan yerləşdirmə (8 şəklə qədər), moderator yoxlaması
- Admin paneli: elanları təsdiqləmək və ya rədd etmək, istifadəçiləri bloklamaq, planları dəyişmək, ödənişlərə baxmaq
- Abunəlik planları: Pulsuz (3 elan), Usta (15 ₼/ay), Biznes (39 ₼/ay)

## Kompüterdə işə salmaq
1. Node.js 22.5 və ya daha yeni versiyanı quraşdırın: https://nodejs.org
2. Bu qovluqda terminalı açın və bu əmri yazın: `npm start`
3. Brauzerdə http://localhost:3000 ünvanını açın

Sınaq ödənişi ilə yoxlamaq üçün: `npm run test-pay`

## Admin hesabı
Sayt ilk dəfə işə düşəndə admin hesabı özü yaranır:
- E-poçt: `admin@axtartap.az`
- Şifrə terminalda göstərilir və `data/admin-password.txt` faylına yazılır.
Daxil olandan sonra Kabinet bölməsində şifrəni dəyişin və həmin faylı silin.
Öz e-poçtunuzu və şifrənizi təyin etmək üçün saytı ilk dəfə belə işə salın:
`ADMIN_EMAIL=siz@mail.az ADMIN_PASSWORD=GüclüŞifrə123 npm start`

## İnternetə yükləmək (hamının açması üçün)
Node.js dəstəkləyən istənilən hostinq uyğundur: Render, Railway, Fly.io, ya da öz VPS serveriniz.
- Başlatma əmri: `npm start`
- Daimi disk (persistent disk / volume) qoşun və `DATA_DIR` dəyişənini ona yönəldin. Verilənlər bazası və şəkillər oradadır.
- Domen alın (məs. axtartap.az) və HTTPS-i aktiv edin.
- HTTPS aktiv olandan sonra bu dəyişənləri yazın: `SITE_URL=https://axtartap.az` və `COOKIE_SECURE=1`

## Ödəniş (abunəlik)
Sayt kart nömrəsini heç vaxt özü qəbul etmir. İstifadəçi bankın təhlükəsiz səhifəsinə yönləndirilir.
1. Ödəniş provayderi ilə müqavilə bağlayın: Payriff, Epoint, Kapital Bank, ABB və s.
2. Onların verdiyi açarları və sənədlərdəki qaydaları `payments.js` faylındakı `create()` və `verify()` funksiyalarına yazın. Faylda nümunə var.
3. `PAYMENT_TEST=1` yalnız yoxlama üçündür. Real saytda onu söndürün, yoxsa abunəlik pulsuz aktivləşər.

## Dəyişənlər
| Ad | Nə üçündür |
|---|---|
| PORT | Port (standart 3000) |
| DATA_DIR | Verilənlər bazasının qovluğu |
| ADMIN_EMAIL / ADMIN_PASSWORD | İlk admin hesabı |
| SITE_URL | Saytın tam ünvanı (ödəniş geri dönüşü üçün) |
| COOKIE_SECURE | HTTPS-də 1 |
| PAYMENT_TEST | 1 olduqda sınaq ödənişi |
