/**
 * The seller and data controller behind HeyQR, as registered in Poland's CEIDG (public register data). The Terms and
 * the Privacy & Cookies Policy read it from here. Payout bank details never belong in this file or anywhere public.
 */
export const SELLER = {
  name: "YAUHENI BYKOUSKI",
  product: "HeyQR",
  nip: "5252931108",
  regon: "523661219",
  address: { street: "ul. Jerzego Ficowskiego 6 lok. 23", postcode: "01-747", city: "Warszawa", country: "Poland" },
  /** Start of the registered business (CEIDG). Not shown in the documents today. */
  registeredSince: "2022-11-14",
} as const;

export const sellerAddress = (country: string = SELLER.address.country) =>
  `${SELLER.address.street}, ${SELLER.address.postcode} ${SELLER.address.city}, ${country}`;
