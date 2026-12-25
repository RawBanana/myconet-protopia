/**
 * Protopia's camping listing, ready to paste into the websites it goes on. The price and the booking link come from the
 * portal, so a listing never says something else. Only what is there today: no promise of platforms, roofs or lights.
 */
export type ListingWords = 'full' | 'short' | 'facts' | 'community' | 'message'
export type ListingLang = 'en' | 'es'
export interface ListingFacts {
  /** "USD 30" */
  price: string
  /** Tax on top, in percent */
  vat: number
  /** The most people one spot takes */
  largest: number
  noticeDays: number
  /** This website's own booking link; null where the website doesn't allow one */
  link: string | null
}

export const WORDS_LABEL: Record<ListingWords, string> = { full: 'Full text', short: 'Short text', facts: 'Plain facts', community: 'Community text', message: 'Message' }

export function listingText(words: ListingWords, lang: ListingLang, f: ListingFacts): string {
  const es = lang === 'es'
  const price = es
    ? `${f.price} por persona por noche, con tres comidas al día${f.vat ? `, más ${f.vat}% de IVA` : ''}.`
    : `${f.price} a person a night, with three meals a day${f.vat ? `, plus ${f.vat}% VAT` : ''}.`
  const book = es
    ? `Reserve con al menos ${f.noticeDays} días de anticipación${f.link ? `: ${f.link}` : '.'}`
    : `Book at least ${f.noticeDays} days ahead${f.link ? `: ${f.link}` : '.'}`
  const p = (...parts: string[]) => parts.join('\n\n')

  if (words === 'full') return es ? p(
    'Camping natural en Protopia: selva, ríos y tres comidas al día',
    'Protopia es una comunidad de coliving y una finca de permacultura de 14 hectáreas en Cabanga, en el norte de Costa Rica. Hay ríos, una catarata, pozas para nadar y senderos, con vistas al volcán Tenorio y al lago de Nicaragua.',
    `Es camping natural, no un camping con parcelas marcadas. Usted trae su tienda y escoge su lugar en terreno abierto o en el bosque, o nosotros le sugerimos uno. Hay lugares pequeños para una o dos personas y otros para grupos de hasta ${f.largest}.`,
    'Incluye: tres comidas al día (vegetarianas, veganas y con carne), duchas calientes y baños compartidos, internet Starlink, el espacio de coworking, los ríos, la catarata y los senderos.',
    'Traiga: tienda impermeable, colchoneta, saco de dormir, linterna y ropa para la lluvia. Es bosque lluvioso y es probable que llueva en cualquier mes. Todavía no hay plataformas ni techo para las tiendas.',
    'Solo tiendas. No tenemos espacio para campers ni autocaravanas.',
    price, book,
  ) : p(
    'Natural camping at Protopia: jungle, rivers and three meals a day',
    'Protopia is a coliving community and permaculture farm on 14 hectares in Cabanga, in the north of Costa Rica. There are rivers, a waterfall, swimming holes and trails on the land, and views to Tenorio Volcano and Lake Nicaragua.',
    `This is natural camping, not a campground with marked pitches. You bring your tent and choose your own spot in the open or in the forest, or we suggest one. There are small spots for one or two people, and others for groups of up to ${f.largest}.`,
    'Included: three meals a day (vegetarian, vegan and meat options), shared hot showers and toilets, Starlink internet, the coworking space, the rivers, the waterfall and the trails.',
    'Bring: a waterproof tent, a mat, a sleeping bag, a torch and clothes for rain. This is the rainforest, and rain is likely in any month. There are no platforms or roofs for tents yet.',
    'Tents only. We don’t have space for campervans or motorhomes.',
    price, book,
  )
  if (words === 'short') return es ? p(
    `Camping natural con su propia tienda en 14 hectáreas de bosque y finca en Cabanga, Alajuela. Escoja su lugar, solo o en grupo de hasta ${f.largest}. Ríos, catarata, duchas calientes y baños compartidos, wifi. Llueve con frecuencia: traiga una tienda impermeable. Solo tiendas, sin campers.`, price, book,
  ) : p(
    `Natural camping with your own tent on 14 hectares of forest and farm in Cabanga, Alajuela. Choose your own spot, alone or in a group of up to ${f.largest}. Rivers, a waterfall, shared hot showers and toilets, wifi. It rains often, so bring a waterproof tent. Tents only, no campervans.`, price, book,
  )
  if (words === 'facts') return es ? [
    'Nombre: Protopia', 'Tipo: camping, solo tiendas (traiga la suya)', 'Lugar: Cabanga (Pueblo Nuevo), Alajuela, Costa Rica', `Grupos: hasta ${f.largest} personas por lugar`,
    'Servicios: duchas calientes, baños, comidas, wifi', 'Vehículos en el terreno: no', `Precio: ${price}`, `Reservas: ${book}`,
  ].join('\n') : [
    'Name: Protopia', 'Type: campsite, tents only (bring your own)', 'Place: Cabanga (Pueblo Nuevo), Alajuela, Costa Rica', `Groups: up to ${f.largest} people a spot`,
    'Facilities: hot showers, toilets, meals, wifi', 'Vehicles on the ground: no', `Price: ${price}`, `Booking: ${book}`,
  ].join('\n')
  if (words === 'community') return es ? p(
    'Protopia es una comunidad de coliving y una finca de permacultura en Cabanga, en el norte de Costa Rica: 14 hectáreas con ríos, catarata y bosque, comidas en común tres veces al día y un espacio de coworking con internet Starlink.',
    'Una forma sencilla de conocernos es acampar: traiga su tienda, escoja su lugar y comparta el día a día con quienes viven aquí. También hay camas compartidas, habitaciones privadas y cabañas.',
    `Acampar cuesta ${price}`, book,
  ) : p(
    'Protopia is a coliving community and permaculture farm in Cabanga, in the north of Costa Rica: 14 hectares with rivers, a waterfall and forest, shared meals three times a day, and a coworking space with Starlink internet.',
    'Camping is the simplest way to get to know us: bring your tent, choose your spot and share daily life with the people who live here. There are also shared beds, private rooms and cabins.',
    `Camping is ${price}`, book,
  )
  return es ? p(
    'Hola. En Protopia, una finca comunitaria en Cabanga, Alajuela, abrimos un camping natural para quienes traen su tienda: 14 hectáreas de bosque con ríos y catarata, tres comidas al día y duchas calientes.', price,
    '¿Podrían incluirnos o compartirlo? Con gusto les enviamos fotos y los datos que necesiten.', book,
  ) : p(
    'Hello. Protopia, a community farm in Cabanga, Alajuela, now has natural camping for people with their own tent: 14 hectares of forest with rivers and a waterfall, three meals a day and hot showers.', price,
    'Could you list us or share it? We’re happy to send photos and any details you need.', book,
  )
}
