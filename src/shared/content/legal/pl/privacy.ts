import { SELLER, sellerAddress } from "@/shared/config/seller";
import { META_PIXEL_COOKIES } from "@/shared/lib/consent";
import type { LegalDocument } from "../types";

/**
 * Polityka prywatności i plików cookie: the Polish text of the Privacy & Cookies Policy (../en/privacy.ts), section
 * for section. Draft awaiting Polish legal review (docs/legal/REVIEW.md); written by hand, never machine-translated.
 */
export const privacy: LegalDocument = {
  id: "privacy",
  lang: "pl",
  title: "Polityka prywatności i plików cookie",
  updated: "2026-12-03",
  effective: null,
  intro:
    "Ta polityka wyjaśnia, jakie dane osobowe przetwarza HeyQR, w jakim celu, kto jeszcze je otrzymuje, jak długo są przechowywane i jakie masz prawa, a także jakich plików cookie używa HeyQR. Dotyczy serwisu www.heyqr.me, jego krótkich linków i stron hostowanych oraz API dla programistów.",
  sections: [
    {
      id: "controller",
      title: "Kto odpowiada za Twoje dane",
      blocks: [
        `Administratorem Twoich danych osobowych jest ${SELLER.name}, przedsiębiorca prowadzący jednoosobową działalność gospodarczą wpisaną do CEIDG pod marką ${SELLER.product}, ${sellerAddress("Polska")}, NIP ${SELLER.nip}, REGON ${SELLER.regon}.`,
        "We wszystkich sprawach dotyczących danych napisz na {support}. [[inspektor ochrony danych, jeśli jest wymagany]]",
      ],
    },
    {
      id: "collect",
      title: "Jakie dane zbieramy",
      blocks: [
        {
          list: [
            "Konto (logowanie przez Google): imię i nazwisko, adres e-mail i zdjęcie profilowe z Google, identyfikator Twojego konta Google, tokeny logowania zwracane przez Google oraz wybrany język.",
            "Sesje logowania: adres IP i identyfikator przeglądarki (user agent) zapisane przy logowaniu oraz czas wygaśnięcia sesji.",
            "Twoje kody i strony: treść (adresy, teksty, dane Wi-Fi, wizytówki, wydarzenia itp.), adresy docelowe i ich wcześniejsze wersje, projekty, układy, nazwy, strony hostowane i menu (w tym dostępność dań), zestawy Café Kit, lokalizacje kodów, arkusze Batch Studio oraz przesłane pliki (logo, zdjęcia, PDF).",
            "Monitorowanie adresów docelowych: wyniki naszych automatycznych sprawdzeń adresów docelowych Twoich kodów (status, przyczyna, czas) oraz wysyłane do Ciebie e-maile z powiadomieniami.",
            "Zakupy i plany: co kupiłeś, kwoty, waluta, status, identyfikatory Stripe Twojego klienta, płatności i subskrypcji, kredyty, wykorzystanie limitów, zwroty oraz daty okresu próbnego. Zob. „Płatności i Stripe”.",
            "Skany: dla każdego kodu dynamicznego liczba skanów dziennie. Nie zapisujemy niczego o osobie skanującej: adresu IP, urządzenia, lokalizacji, plików cookie ani strony odsyłającej.",
            "Testy wydruku telefonem: który układ i jakie ustawienia druku testowano. Przy publicznej próbce także jednokierunkowy skrót (hash) adresu IP odwiedzającego, wyłącznie do ograniczania powtórnych prób.",
            "API dla programistów: klucze API (tylko identyfikator i jednokierunkowy skrót sekretu), czas ostatniego użycia, liczba zapytań na minutę i wyniki ostatnich zapytań do bezpiecznego ponawiania.",
            "Zgłoszenia stron hostowanych: powód, podane szczegóły i adres e-mail oraz jednokierunkowy skrót adresu IP, wyłącznie do ograniczania powtórnych zgłoszeń.",
            "Powiadomienia o wydaniach i opinie o dokumentacji: adres e-mail podany do powiadomień o wydaniach oraz anonimowe odpowiedzi tak/nie na pytanie „Czy ta strona była pomocna?”.",
            "Obsługa: treść Twoich wiadomości i nasze odpowiedzi.",
          ],
        },
        "Podanie danych jest dobrowolne, ale bez logowania przez Google nie możesz pobierać, kupować ani zapisywać kodów, a bez danych płatniczych nie możesz dokonać zakupu.",
      ],
    },
    {
      id: "payments",
      title: "Płatności i Stripe",
      blocks: [
        "Płatności są przyjmowane na stronie płatności Stripe, a subskrypcjami zarządzasz w portalu klienta Stripe. HeyQR przekazuje Stripe adres e-mail Twojego konta, identyfikator Twojego konta w HeyQR oraz informację, co kupujesz. Dane płatnicze i adres rozliczeniowy (potrzebny do obliczenia podatku) Stripe zbiera bezpośrednio od Ciebie na swoich stronach. HeyQR nigdy nie otrzymuje danych Twojej karty ani adresu rozliczeniowego.",
        "Stripe przekazuje HeyQR identyfikatory Twojego klienta, zamówienia, płatności i subskrypcji, kwoty i walutę, status płatności, subskrypcji i zwrotów oraz daty okresów rozliczeniowych i ewentualnego anulowania. HeyQR przechowuje te dane, aby odblokować zakupy, obsługiwać plan i prowadzić dokumentację rozliczeniową.",
        "Stripe przetwarza też dane płatnicze we własnych celach, np. zapobiegania oszustwom i wypełniania obowiązków prawnych, jako odrębny administrator, zgodnie ze swoją polityką prywatności (stripe.com/privacy).",
      ],
    },
    {
      id: "use",
      title: "Cele i podstawy prawne",
      blocks: [
        {
          list: [
            "Logowanie, przechowywanie, renderowanie i udostępnianie kodów, plików i stron hostowanych, przekierowania kodów dynamicznych, statystyki skanów, monitorowanie adresów docelowych i obsługa: świadczenie usługi, o którą prosisz (art. 6 ust. 1 lit. b RODO).",
            "Przyjmowanie płatności, odblokowywanie zakupów, obsługa planów i okresu próbnego, zwroty i potwierdzenia: wykonanie umowy (art. 6 ust. 1 lit. b RODO).",
            "Prowadzenie dokumentacji rozliczeniowej i podatkowej: wypełnienie obowiązków wynikających z polskich przepisów podatkowych i o rachunkowości (art. 6 ust. 1 lit. c RODO).",
            "Bezpieczeństwo usługi, ograniczanie nadużyć, rozpatrywanie zgłoszeń, wykrywanie i naprawianie błędów oraz ustalanie lub obrona roszczeń: nasz prawnie uzasadniony interes (art. 6 ust. 1 lit. f RODO).",
            "E-maile o wydaniach i Meta Pixel: Twoja zgoda (art. 6 ust. 1 lit. a RODO), którą możesz w każdej chwili wycofać bez wpływu na wcześniejsze przetwarzanie.",
          ],
        },
        "HeyQR nie sprzedaje danych osobowych, nie wyświetla reklam i nie podejmuje wobec Ciebie zautomatyzowanych decyzji, w tym opartych na profilowaniu, wywołujących skutki prawne lub podobnie istotne.",
      ],
    },
    {
      id: "public",
      title: "Co widzą inne osoby",
      blocks: [
        "Kod statyczny zawiera treść we wzorze, więc każdy, kto go zeskanuje, może ją odczytać. Krótki link kodu dynamicznego prowadzi każdego skanującego do adresu docelowego. Opublikowana strona hostowana wraz ze zdjęciami i plikami jest publiczna dla każdego, kto ma link. Wersje robocze, nieopublikowane zmiany, dane konta i statystyki skanów są prywatne.",
      ],
    },
    {
      id: "cookies",
      title: "Pliki cookie i pamięć przeglądarki",
      blocks: [
        "Niezbędne pliki cookie i pamięć przeglądarki, zawsze włączone, bo serwis ich potrzebuje:",
        {
          list: [
            "Pliki cookie logowania (Better Auth): utrzymują zalogowanie; ustawiane tylko przy logowaniu, wygasają 7 dni od ostatniego użycia HeyQR lub po wylogowaniu.",
            "NEXT_LOCALE: zapamiętuje wybrany język.",
            "heyqr_currency: zapamiętuje walutę wybraną dla cen (1 rok).",
            "hq_consent: zapamiętuje Twój wybór dotyczący plików cookie (180 dni).",
            "Pamięć przeglądarki (localStorage): przechowuje projekt gościa w tej przeglądarce do zalogowania, niezapisane zmiany układu do odzyskania oraz ustawienia widoku edytora. Dane pozostają na Twoim urządzeniu.",
          ],
        },
        `Marketingowe pliki cookie, tylko jeśli wybierzesz „Zezwól na marketingowe pliki cookie”: Meta Pixel i jego pliki cookie (${META_PIXEL_COOKIES.join(", ")}). Zob. „Pomiar marketingowy”.`,
        "HeyQR nie używa innych reklamowych ani analitycznych plików cookie.",
      ],
    },
    {
      id: "marketing",
      title: "Pomiar marketingowy (Meta Pixel)",
      blocks: [
        "Wyłącznie za Twoją zgodą HeyQR używa Meta Pixel do pomiaru skuteczności własnych reklam. Dopóki nie zezwolisz na marketingowe pliki cookie, piksel nie jest wczytywany i nic nie trafia do Meta.",
        "Po wyrażeniu zgody Meta otrzymuje jedno wyświetlenie strony za każdym razem, gdy ta przeglądarka otworzy jedną z publicznych stron HeyQR: stronę główną, Cennik, Café Kit, Politykę prywatności, Regulamin i dokumentację API. Meta otrzymuje adres strony (wyłącznie z parametrami kampanii, nigdy innymi), adres strony, z której przyszedłeś, zgłaszany przez przeglądarkę, adres IP i identyfikator przeglądarki oraz swoje pliki cookie. Dane konta, treści kodów, menu, strony hostowane, krótkie linki, strony logowania, płatności i konta nigdy nie są przesyłane. Automatyczne zbieranie zdarzeń i zaawansowane dopasowanie są wyłączone.",
        "W zakresie zbierania i przekazywania tych danych HeyQR i Meta Platforms Ireland Limited są współadministratorami; dalej Meta przetwarza je zgodnie ze swoją polityką prywatności (facebook.com/privacy/policy) i może przekazywać je do Stanów Zjednoczonych. [[uzgodnienia współadministratorów z Meta]]",
        "Twój wybór: „Ustawienia plików cookie” na dole każdej strony ponownie otwierają wybór. „Tylko niezbędne” od razu zatrzymuje piksel, informuje Meta o wycofaniu zgody i usuwa jego pliki cookie z tej przeglądarki. Wybór w innej przeglądarce lub na innym urządzeniu jest odrębny.",
      ],
    },
    {
      id: "providers",
      title: "Kto jeszcze otrzymuje dane",
      blocks: [
        "Poniżsi dostawcy otrzymują tylko dane potrzebne do swojego zadania. Ci, którzy działają w naszym imieniu (podmioty przetwarzające), przetwarzają dane na nasze polecenie na podstawie umów powierzenia:",
        {
          list: [
            "Google: logowanie przez Google (Google jest odrębnym administratorem w zakresie Twojego konta Google). [[dostawca skrzynki obsługi klienta]]",
            "Stripe: płatności, subskrypcje i obliczanie podatku (zob. „Płatności i Stripe”).",
            "Vercel: hosting serwisu i API (podmiot przetwarzający).",
            "Neon: hosting bazy danych w AWS us-east-2 (Ohio, Stany Zjednoczone) (podmiot przetwarzający).",
            "[[dostawca przechowywania przesłanych i płatnych plików: Cloudflare R2 lub inny]] (podmiot przetwarzający).",
            "Resend: wysyłka potwierdzeń zakupu i powiadomień o adresach docelowych: imię i nazwisko, adres e-mail i treść wiadomości (podmiot przetwarzający).",
            "Sentry: raporty błędów, skonfigurowane tak, by nie przesyłać danych użytkownika, plików cookie, nagłówków, treści zapytań ani parametrów adresu; identyfikatory i sekrety są usuwane przed wysłaniem (podmiot przetwarzający).",
            "Meta: Meta Pixel, wyłącznie za Twoją zgodą (zob. „Pomiar marketingowy”).",
          ],
        },
        "Udostępniamy też dane, gdy wymaga tego prawo, np. organom podatkowym lub sądom.",
      ],
    },
    {
      id: "transfers",
      title: "Przekazywanie danych poza EOG",
      blocks: [
        "Niektórzy dostawcy przetwarzają dane w Stanach Zjednoczonych. Jeśli dostawca uczestniczy w programie EU–US Data Privacy Framework, przekazanie opiera się na decyzji Komisji Europejskiej stwierdzającej odpowiedni stopień ochrony; w przeciwnym razie — na standardowych klauzulach umownych Komisji. [[potwierdzenie zabezpieczeń stosowanych przez każdego dostawcę]] Kopię zabezpieczeń możesz uzyskać, pisząc na {support}.",
      ],
    },
    {
      id: "retention",
      title: "Jak długo przechowujemy dane",
      blocks: [
        {
          list: [
            "Dane konta, kody, strony i pliki: dopóki istnieje Twoje konto. [[po jakim czasie od usunięcia konta dane są usuwane, w tym z kopii zapasowych]]",
            "Usunięte kody: przechowywane, aby można było cofnąć usunięcie. [[jak długo usunięte kody są przechowywane przed trwałym usunięciem]]",
            "Przesłane logo, których nie używa żaden zapisany projekt: usuwane automatycznie po 24 godzinach.",
            "Dokumentacja rozliczeniowa: tak długo, jak wymagają tego polskie przepisy podatkowe i o rachunkowości, co do zasady 5 lat od końca roku, w którym upłynął termin płatności podatku. [[do potwierdzenia]]",
            "Sesje logowania: do ich wygaśnięcia. [[okres przechowywania wygasłych sesji]]",
            "Sprawdzenia adresów docelowych: przechowujemy tylko ostatnie sprawdzenia każdego kodu.",
            "Zgłoszenia, korespondencja z obsługą i adresy do powiadomień o wydaniach: [[okresy przechowywania]]",
            "Pliki cookie: jak opisano w punkcie „Pliki cookie i pamięć przeglądarki”.",
          ],
        },
      ],
    },
    {
      id: "rights",
      title: "Twoje prawa",
      blocks: [
        "Masz prawo dostępu do swoich danych i otrzymania ich kopii, ich sprostowania, usunięcia, ograniczenia przetwarzania, przeniesienia oraz wniesienia sprzeciwu wobec przetwarzania opartego na naszym prawnie uzasadnionym interesie. Jeśli przetwarzamy dane na podstawie zgody, możesz ją w każdej chwili wycofać.",
        "Aby skorzystać z tych praw, napisz na {support}, najlepiej z adresu e-mail swojego konta, abyśmy mogli potwierdzić Twoją tożsamość. Odpowiadamy w ciągu miesiąca; w przypadku złożonych żądań termin może zostać przedłużony o kolejne dwa miesiące, o czym Cię poinformujemy wraz z przyczyną. Usuwanie konta i eksport danych nie są jeszcze dostępne w aplikacji, dlatego obsługujemy te żądania e-mailem.",
        "W aplikacji możesz też zmieniać i usuwać kody w zakładce Moje kody QR, anulować plan w zakładce Plan i płatności, unieważniać klucze API, zmienić wybór dotyczący plików cookie w Ustawieniach plików cookie oraz wyczyścić pamięć tej przeglądarki.",
        "Możesz wnieść skargę do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa, uodo.gov.pl) lub do organu ochrony danych w państwie, w którym mieszkasz lub pracujesz.",
      ],
    },
    {
      id: "contact",
      title: "Zmiany i kontakt",
      blocks: [
        "Jeśli ta polityka zmieni się w sposób dla Ciebie istotny, poinformujemy Cię przed wejściem zmiany w życie. Aktualna wersja jest zawsze dostępna pod adresem www.heyqr.me/pl/privacy.",
        "Pytania dotyczące prywatności: {support}.",
      ],
    },
  ],
};
