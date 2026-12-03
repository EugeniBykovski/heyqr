import { SELLER, sellerAddress } from "@/shared/config/seller";
import type { LegalDocument } from "../types";

/**
 * Regulamin: the Polish text of the Terms of Service (../en/terms.ts), section for section. Draft awaiting Polish legal
 * review (docs/legal/REVIEW.md); written by hand, never machine-translated.
 */
export const terms: LegalDocument = {
  id: "terms",
  lang: "pl",
  title: "Regulamin",
  updated: "2026-12-03",
  effective: null,
  intro: `Niniejszy Regulamin określa zasady korzystania z HeyQR pod adresem www.heyqr.me: projektowania, kupowania i pobierania kodów QR, kodów dynamicznych i stron hostowanych, planów, okresu próbnego, Café Kit oraz API dla programistów. Jest on także regulaminem świadczenia usług drogą elektroniczną. HeyQR prowadzi ${SELLER.name}, który jest sprzedawcą wszystkiego, co kupujesz w HeyQR.`,
  sections: [
    {
      id: "seller",
      title: "Kto prowadzi HeyQR",
      blocks: [
        {
          list: [
            `${SELLER.name}, przedsiębiorca prowadzący jednoosobową działalność gospodarczą wpisaną do Centralnej Ewidencji i Informacji o Działalności Gospodarczej (CEIDG), pod marką ${SELLER.product}`,
            `Adres: ${sellerAddress("Polska")}`,
            `NIP: ${SELLER.nip} · REGON: ${SELLER.regon}`,
            "Adres e-mail do spraw obsługi, reklamacji, odstąpienia od umowy i danych osobowych: {support}",
          ],
        },
        "W Regulaminie „my” i „HeyQR” oznaczają powyższego sprzedawcę, a „Ty” — osobę lub firmę korzystającą z HeyQR. „Konsument” oznacza konsumenta, a także osobę fizyczną prowadzącą działalność gospodarczą, która zawiera umowę niemającą dla niej charakteru zawodowego — w tych sprawach prawo polskie traktuje ją jak konsumenta.",
      ],
    },
    {
      id: "service",
      title: "Co oferuje HeyQR i czego potrzebujesz",
      blocks: [
        "Projektowanie, podgląd i test skanowania są bezpłatne i nie wymagają konta. Płatne usługi opisują punkty „Zakupy jednorazowe” i „Plany” poniżej oraz strona Cennik.",
        "Do korzystania z HeyQR potrzebujesz aktualnej przeglądarki internetowej z włączoną obsługą JavaScript i plików cookie oraz dostępu do internetu. Aby pobierać pliki, kupować lub zarządzać kodami, logujesz się kontem Google. Pliki do druku są w formacie PDF i wymagają programu do jego odczytu.",
        "Korzystanie z usług internetowych wiąże się z ryzykiem, np. złośliwego oprogramowania, phishingu lub przejęcia konta. Dbaj o bezpieczeństwo swojej przeglądarki i konta Google.",
      ],
    },
    {
      id: "account",
      title: "Twoje konto",
      blocks: [
        "Logujesz się przez Google; HeyQR nie oferuje logowania hasłem. Pierwsze logowanie zakłada konto i zawiera umowę o bezpłatne usługi elektroniczne HeyQR, która trwa do usunięcia konta.",
        "Odpowiadasz za działania na swoim koncie i za bezpieczeństwo dostępu do konta Google. Jeśli podejrzewasz, że ktoś inny z niego korzystał, napisz na {support}.",
        "Musisz mieć ukończone [[minimalny wiek]] lat i móc zaakceptować Regulamin.",
        "Możesz w każdej chwili rozwiązać tę umowę, prosząc o usunięcie konta na {support}. Usuwanie konta nie jest jeszcze dostępne w aplikacji, dlatego obsługujemy je e-mailem. Usunięcie konta nie powoduje zwrotu za plan ani zakup; najpierw anuluj plan (zob. „Plany”).",
      ],
    },
    {
      id: "content",
      title: "Twoje kody i treści",
      blocks: [
        "Zachowujesz wszystkie prawa do tego, co dodajesz: adresów, tekstów, danych kontaktowych, logo, zdjęć, plików PDF, menu, podpisów i projektów. Udzielasz HeyQR uprawnień potrzebnych do przechowywania, renderowania i udostępniania tych treści w ramach usługi, w tym do pokazywania opublikowanych stron hostowanych każdemu, kto zeskanuje kod.",
        "Potwierdzasz, że możesz korzystać z przesyłanych materiałów, a treść i adres docelowy kodu są zgodne z prawem.",
        "Kod statyczny zawiera treść w samym wzorze. Po pobraniu działa bez HeyQR, a HeyQR nie może go zmienić ani wyłączyć.",
      ],
    },
    {
      id: "ordering",
      title: "Zamówienie i płatność",
      blocks: [
        "Przed zapłatą podsumowanie zamówienia pokazuje, co kupujesz, i cenę w dolarach amerykańskich (USD) lub złotych (PLN). Podatek, jeśli ma zastosowanie, jest obliczany na stronie płatności Stripe na podstawie podanego tam adresu rozliczeniowego i pokazywany przed potwierdzeniem. Na tej stronie możesz też wpisać kod promocyjny.",
        "Płacisz na stronie płatności prowadzonej przez Stripe. Sprzedawcą jest HeyQR: Stripe obsługuje płatność dla HeyQR jako dostawca usług płatniczych i nie jest stroną Twojej umowy z HeyQR. HeyQR nigdy nie otrzymuje danych Twojej karty.",
        "Umowa o płatną usługę zostaje zawarta z chwilą potwierdzenia płatności na stronie Stripe. Zakup zostaje odblokowany, gdy Stripe potwierdzi płatność HeyQR, zwykle w ciągu kilku sekund. Strona Stripe potwierdza płatność, a przy zakupie kodu HeyQR wysyła też potwierdzenie e-mailem. [[potwierdzenie e-mailem dla planów i Static Packs]]",
        "Gdy jedno zamówienie łączy plan z zakupem jednorazowym, np. Print Pack, podsumowanie pokazuje dwie kwoty: kwotę do zapłaty dziś (pierwszy miesiąc planu wraz z zakupem jednorazowym) oraz kwotę pobieraną przy każdym odnowieniu (sam plan). Zakup jednorazowy jest płatny tylko raz.",
      ],
    },
    {
      id: "buying",
      title: "Zakupy jednorazowe",
      blocks: [
        {
          list: [
            "Single QR: jednorazowa płatność za jeden kod statyczny. Obejmuje pliki PNG i SVG wszystkich układów tego kodu, edycję projektu i ponowne pobieranie, dopóki istnieje Twoje konto. Nic się nie odnawia.",
            "Static Packs: kredyty na odblokowanie kodów statycznych; jeden kredyt odblokowuje jeden kod statyczny ze wszystkim, co obejmuje Single QR. Kredyty nie wygasają.",
            "Print Pack: jednorazowa płatność za pliki do druku jednego kodu (PDF do druku, edytowalny SVG i specyfikacja druku) dla jego układów mierzonych w milimetrach. Dla kodu statycznego możesz pobierać je ponownie, dopóki istnieje Twoje konto. Dla kodu dynamicznego można je pobierać, dopóki kod jest aktywny w ramach planu, ponieważ pliki zawierają jego krótki link. Plan Studio obejmuje 5 Print Packów w każdym miesiącu rozliczeniowym.",
            "Café Kit: kod menu z trzema elementami do druku. Jest płatny jako suma swoich części, pokazanych przed zapłatą: kodu (Single QR dla zestawu statycznego, plan dla zestawu dynamicznego) i Print Packa tego kodu.",
          ],
        },
        "Pliki są gotowe do pobrania od razu po odblokowaniu zakupu: w Eksporcie, na stronie kodu, a pliki do druku także w Podglądzie wydruku.",
      ],
    },
    {
      id: "plans",
      title: "Plany, okres próbny i anulowanie",
      blocks: [
        "Starter i Studio to miesięczne subskrypcje, płatne z góry za każdy miesiąc, licząc od dnia wykupienia. Odnawiają się automatycznie co miesiąc, w cenie pokazanej przy zakupie, aż do anulowania. Każdy miesiąc rozliczeniowy obejmuje:",
        {
          list: [
            "Starter: do 5 jednocześnie aktywnych kodów dynamicznych i 10 odblokowań kodów statycznych.",
            "Studio: do 25 jednocześnie aktywnych kodów dynamicznych, 40 odblokowań kodów statycznych i 5 Print Packów.",
          ],
        },
        "Miesięczne odblokowania i Print Packi odnawiają się przy każdym odnowieniu; niewykorzystane nie przechodzą na kolejny miesiąc. Kod statyczny odblokowany w ramach planu pozostaje odblokowany po zakończeniu planu. Jeśli zmienimy cenę planu, poinformujemy Cię e-mailem co najmniej [[termin powiadomienia o zmianie ceny]] przed odnowieniem, którego zmiana dotyczy; do tego czasu możesz anulować plan.",
        "Jeśli płatność za odnowienie się nie powiedzie, plan działa dalej, dopóki Stripe ponawia próbę. Jeśli płatność nie zostanie uregulowana, plan się kończy.",
        "Okres próbny trwa 7 dni, nie wymaga karty i nigdy nie powoduje obciążenia. Obejmuje jeden testowy kod dynamiczny z prawdziwym krótkim linkiem. Po zakończeniu okresu próbnego ten kod przestaje przekierowywać, chyba że wybierzesz plan.",
        "Plan możesz anulować w każdej chwili w zakładce Plan i płatności → Zarządzaj subskrypcją. Anulowanie wstrzymuje kolejne odnowienia: plan, jego kody i pobieranie działają do końca opłaconego miesiąca, a przed tą datą możesz cofnąć anulowanie. Anulowanie nie powoduje zwrotu za bieżący miesiąc i jest niezależne od prawa odstąpienia od umowy opisanego niżej.",
      ],
    },
    {
      id: "plan-end",
      title: "Gdy plan się kończy",
      blocks: [
        "Od końca opłaconego okresu (lub gdy nieopłacone odnowienie nie zostanie uregulowane) kody dynamiczne i strony hostowane planu, w tym hostowane menu, przestają działać: osoby skanujące widzą neutralną stronę „Ten link jest nieaktywny” zamiast Twojego adresu docelowego lub strony, a plików kodu, w tym plików Print Pack, nie można pobrać.",
        "Nic nie jest usuwane. Krótki link, adres docelowy, projekt, treść strony hostowanej i liczba skanów każdego kodu zostają zachowane. Jeśli ponownie wykupisz plan, te same wydrukowane kody znów działają pod tymi samymi krótkimi linkami. Kody wstrzymane lub usunięte przez Ciebie oraz strony zdjęte po zgłoszeniu pozostają w tym stanie.",
        "Odblokowane kody statyczne działają dalej wszędzie, gdzie zostały wydrukowane, a ich pliki nadal można pobrać.",
      ],
    },
    {
      id: "withdrawal",
      title: "Prawo odstąpienia od umowy (konsumenci)",
      blocks: [
        "Jako konsument możesz odstąpić od umowy zawartej w HeyQR w terminie 14 dni od dnia jej zawarcia, bez podawania przyczyny. Aby odstąpić, złóż nam jednoznaczne oświadczenie, np. e-mailem na {support} lub pocztą na adres podany wyżej. Możesz skorzystać z wzoru formularza poniżej, ale nie musisz. Do zachowania terminu wystarczy wysłanie oświadczenia przed jego upływem.",
        "HeyQR nie prosi przy płatności o zgodę na natychmiastowe dostarczenie treści cyfrowych i rezygnację z prawa odstąpienia ani o żądanie rozpoczęcia planu przed upływem terminu na odstąpienie. Dlatego prawo to przysługuje przy każdym zakupie, także gdy pliki zostały już pobrane, a plan był już używany: jeśli odstąpisz w terminie, zwrócimy całą kwotę zapłaconą za tę umowę.",
        "Zwrotu dokonujemy w ciągu 14 dni od otrzymania oświadczenia, tą samą metodą płatności, za pośrednictwem Stripe, bez kosztów po Twojej stronie. Gdy zwrócona zostaje płatność jednorazowa, z konta znika to, co ona odblokowała: płatne pliki kodu lub niewykorzystane kredyty pakietu (kody już odblokowane jego kredytami pozostają odblokowane). Gdy odstępujesz od umowy o plan, kończymy też subskrypcję.",
        "Odstąpienie kończy umowę i oznacza zwrot pieniędzy; anulowanie planu (zob. „Plany”) jedynie wstrzymuje kolejne odnowienia. Możesz skorzystać z każdej z tych możliwości.",
        "Wzór formularza odstąpienia od umowy: „Adresat: " +
          SELLER.name +
          ", " +
          sellerAddress("Polska") +
          ", {support}. Niniejszym informuję o moim odstąpieniu od umowy dotyczącej: … Data zamówienia: … Imię i nazwisko: … Adres e-mail konta HeyQR: … Data: …”",
      ],
    },
    {
      id: "complaints",
      title: "Reklamacje",
      blocks: [
        "HeyQR ma obowiązek dostarczać pliki i usługi zgodne z Regulaminem i z opisem przedstawionym przed zapłatą. Jeśli coś nie działa zgodnie z opisem, np. plik się nie pobiera albo kod dynamiczny nie przekierowuje mimo aktywnego planu, napisz na {support}. Podaj adres e-mail konta HeyQR, opisz problem i kiedy go zauważyłeś oraz czego oczekujesz: naprawy, obniżenia ceny lub odstąpienia od umowy.",
        "Odpowiadamy w ciągu 14 dni od otrzymania reklamacji. Jeśli jesteś konsumentem, Twoje ustawowe uprawnienia w razie braku zgodności treści cyfrowej lub usługi cyfrowej z umową przysługują w pełni i Regulamin ich nie ogranicza.",
        "Jeśli nie dojdziemy do porozumienia, konsumenci w Polsce mogą skorzystać z bezpłatnej pomocy miejskiego lub powiatowego rzecznika konsumentów albo z mediacji lub sądu polubownego przy wojewódzkim inspektoracie Inspekcji Handlowej (WIIH). Więcej informacji: uokik.gov.pl. Udział jest dobrowolny dla obu stron, a droga sądowa pozostaje zawsze otwarta.",
      ],
    },
    {
      id: "dynamic",
      title: "Krótkie linki i strony hostowane",
      blocks: [
        "Kod dynamiczny zawiera stały krótki link www.heyqr.me/r/…, którego adres docelowy możesz zmienić po wydrukowaniu. Strony hostowane (menu, kupon, linki społecznościowe, firma, aplikacje, PDF i produkt) to strony, które HeyQR udostępnia za kodem dynamicznym. Osoby skanujące widzą tylko to, co opublikujesz; wersje robocze pozostają prywatne.",
        "Staramy się, aby krótkie linki i strony hostowane były dostępne przez cały czas, ale prace serwisowe lub awarie mogą czasem przerwać ich działanie. Nie ogranicza to Twoich uprawnień opisanych w punkcie „Reklamacje”.",
      ],
    },
    {
      id: "acceptable-use",
      title: "Zasady korzystania",
      blocks: [
        "Nie używaj HeyQR do działań niezgodnych z prawem lub szkodliwych. W szczególności kody i strony hostowane nie mogą:",
        {
          list: [
            "prowadzić do phishingu, złośliwego oprogramowania, oszustw ani innego wprowadzania w błąd;",
            "naruszać praw innych osób, w tym znaków towarowych i praw autorskich;",
            "zawierać treści nielegalnych, nawołujących do nienawiści lub o charakterze seksualnym ani służyć nękaniu;",
            "służyć do wysyłania spamu ani do obchodzenia zasad innych usług.",
          ],
        },
        "Nie zakłócaj działania usługi: nie próbuj łamać jej zabezpieczeń, przeciążać jej ani odczytywać cudzych danych. API dla programistów ma limity zapytań; używaj kluczy API tylko na własnym serwerze i chroń je przed ujawnieniem.",
      ],
    },
    {
      id: "moderation",
      title: "Zgłoszenia i moderacja",
      blocks: [
        "Każdy może zgłosić stronę hostowaną przyciskiem „Zgłoś tę stronę”, a nielegalne treści można też zgłaszać na {support}. Rozpatrujemy zgłoszenia i możemy zdjąć stronę, która jest nielegalna lub narusza Regulamin. Zdjęta strona jest niedostępna dla wszystkich skanujących, a na Twoim koncie zobaczysz, że została zdjęta i dlaczego. Zdjęcie strony nie usuwa kodu.",
        "Możemy zawiesić lub zamknąć konto, które poważnie lub wielokrotnie narusza Regulamin. Możesz poprosić o ponowne rozpatrzenie zdjęcia strony lub zawieszenia, pisząc na {support}. [[procedura powiadomień i odwołań: terminy i sposób rozpatrywania]]",
      ],
    },
    {
      id: "liability",
      title: "Odpowiedzialność",
      blocks: [
        "Przed drukiem sprawdź, czy kod się skanuje i prowadzi tam, gdzie chcesz: test skanowania pomaga, ale nie jest gwarancją dla każdej drukarki, materiału i telefonu.",
        "Regulamin nie ogranicza naszej odpowiedzialności wobec konsumentów w zakresie, w jakim prawo na to nie pozwala. [[ograniczenie odpowiedzialności wobec klientów biznesowych, zatwierdzone przez prawnika]]",
      ],
    },
    {
      id: "privacy",
      title: "Dane osobowe",
      blocks: [
        "Przetwarzamy dane osobowe zgodnie z Polityką prywatności i plików cookie (www.heyqr.me/pl/privacy), która wyjaśnia też, jak zmienić wybór dotyczący plików cookie. Marketingowe pliki cookie są opcjonalne i wymagają Twojej odrębnej zgody.",
      ],
    },
    {
      id: "changes",
      title: "Zmiany, prawo właściwe i Regulamin",
      blocks: [
        "Regulamin możesz w każdej chwili przeczytać, zapisać i wydrukować pod adresem www.heyqr.me/pl/terms, a link do niego jest widoczny przed każdą płatnością. Do zakupu stosuje się wersję obowiązującą w chwili zapłaty.",
        "Możemy zmienić Regulamin z ważnych przyczyn, np. zmiany przepisów, sposobu działania HeyQR lub oferowanych usług. Poinformujemy Cię e-mailem i w HeyQR co najmniej [[termin powiadomienia o zmianach]] przed wejściem zmiany w życie. Jeśli się nie zgadzasz, możesz przed tą datą usunąć konto i anulować plan. Zmiany nie dotyczą zakupów już dokonanych.",
        "Regulamin podlega prawu polskiemu. Jeśli jesteś konsumentem, nie pozbawia Cię to ochrony bezwzględnie obowiązujących przepisów państwa, w którym mieszkasz. Spory rozstrzygają sądy właściwe według przepisów prawa; w przypadku klientów biznesowych — sąd właściwy dla adresu sprzedawcy. [[potwierdzenie prawa właściwego i właściwości sądu]]",
        "Regulamin jest dostępny po polsku i po angielsku. [[która wersja językowa jest rozstrzygająca w razie rozbieżności]]",
      ],
    },
  ],
};
