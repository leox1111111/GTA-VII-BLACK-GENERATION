// Dialogi GTA VII - San Varsavia
// Mozesz tu dopisywac wlasne teksty. Kazda linijka to jeden napis w grze.

export const BOHATER = 'Reggie „Łysy” Vance';

// Intro: misja "Złoty Strzał na Pradze" (wyswietla sie na starcie gry)
export const INTRO = [
  ['Mirek', 'Łysy, ja ci mówię, to jest jakaś lipa. Za cicho tu. Zaraz nam tu wjadą na pełnej k***ie i będzie po balu.'],
  ['Łysy', 'Mirek, przestań marudzić jak stara baba na bazarze. Mam to wszystko w małym palcu.'],
  ['Łysy', 'Ten gość wisi mi kupę szmalu, nie odważy się wykręcić żadnego numeru.'],
  ['Mirek', 'Ta, jasne. Tak samo mówiłeś o tym swoim VarsaCoinie, a teraz musimy spie***ać przed komornikiem i połową miasta.'],
  ['Mirek', 'O! Patrz, idą. Trzech typa, ręce w kieszeniach. Mówiłem, że będzie rozpie***l!'],
  ['Łysy', 'Siemanko, panowie! Kto zamawiał towar u Łysego?'],
  ['Szef gangu', 'Co to ma być, k***a? Jakiś żart? Gdzie jest Łysy?'],
  ['Łysy', 'Stoi przed tobą, baranie. A teraz wyskakuj z kasy, kapujesz, sk***ysynu?!'],
  ['Mirek', 'Dawaj hajs, frajerze, bo Łysy dzisiaj nie brał leków!'],
];

// Lysy - powitanie / start
export const POWITANIE = [
  'K***a, stary, relax!',
  'Co jest, k***a? Myśleliście, że Łysy nie przyjedzie? Niespodzianka, sk***ysyny!',
];

// Lysy - kiedy wsiada do auta
export const WSIADANIE = [
  'K***a, stary, relax! Ja tylko pożyczam.',
  'Nice ride. Teraz moja fura, ziomuś.',
  'Mirek, wskakuj! A nie, Mirka nie ma. Whatever.',
];

// Lysy - kiedy dostaje gwiazdke / ucieka przed policja
export const UCIECZKA = [
  'Nie pie***l mi tu o kryptowalutach, Mirek, dawaj gaz!',
  'K***a, stary, relax! To tylko psiarnia!',
  'Oh hell no, nie dzisiaj, panowie władza!',
];

// Lysy - kiedy stoi autem w miejscu (korki)
export const KORKI = [
  'Ja pie***lę, znowu te je***e korki pod Łomiankami... W Atlancie szybciej bym przeszedł na piechotę!',
  'Come on, come on... Ta Wisłostrada to jakiś żart.',
];

// Lysy - BUSTED
export const ZLAPANY = [
  'Dobra, dobra, spokojnie... Mój adwokat to załatwi. Chyba.',
  'K***a, stary, relax! Ja jestem turysta!',
];

// Przechodnie, kiedy Lysy przechodzi obok
export const PRZECHODNIE = [
  'O k***a, patrz, to ten Amerykaniec z TikToka!',
  'Ty, ale ma za***iste buty, ciekawe skąd zaje***ł...',
  'Ej, Łysy! Zrób zdjęcie, zanim cię znowu zawiną na dołek!',
];

// Napisy w intrze: [od sekundy, do sekundy, tekst]
// Momenty pasuja do scen: 0-5.7 ulica i flaga, 8.3-15.9 tramwaj, 15.9-17.7 blok,
// 17.7-19.8 kanapa, 19.8-21.2 rodzice, 21.2-23.2 dziadek, 23.2-30.4 przejazd kolejowy
export const NARRACJA = [
  // [od sekundy, do sekundy, tekst] - jedna linijka na jedna scene ze scenariusza; wpisz tu swoje teksty
  [0.9, 8.2, 'Przyszedłem na świat w zapadłej dziurze, która nazywała się...'],
  [8.6, 15.8, 'Gangsterem możesz zostać, nawet jak w domu wszystko jest w porządku.'],
  [16.0, 19.7, 'Dach nad głową i łóżko zawsze były.'],
  [19.8, 23.1, 'Rodzice mnie kochali, a siostra była najlepsza na świecie.'],
  [23.4, 30.2, 'Serio nie wiem, jak w takiej rodzinie urodził się taki gagatek jak ja.'],
];
