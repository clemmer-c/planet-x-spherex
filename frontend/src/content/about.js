// The About page: what the site is, who made it, how AI was used, and credits.
// Same shape as content/methods.js. The team list lives in data/site.js.

const en = {
  title: "About",
  lead:
    "SPHEREx Star Gazing lets anyone flip through NASA SPHEREx images of the same patch of sky and see what changed: comets and asteroids crossing the stars, the fastest-moving stars, stars that brighten and fade, and the infrared colours that say what things are made of.",
  sections: [
    {
      id: "challenge",
      title: "Why we built it",
      items: [
        {
          text: "It was made for the 2026 NASA Space Apps Challenge, “Planet X and SPHEREx”. Since 2025 SPHEREx has mapped the whole sky every six months in 102 colours of infrared light, far more images than anyone could look through alone. In 1930 Clyde Tombaugh found Pluto by flipping between photographs of the same stars taken days apart; this site puts the same method, and SPHEREx's data, in everyone's hands.",
        },
      ],
    },
    { id: "team", title: "Team", items: [] },
    {
      id: "ai",
      title: "How we used AI",
      items: [
        {
          text: "We used an AI assistant (Anthropic's Claude) while building this site: to help write and review code, draft and edit the explanations, translate them into Spanish, and check the data processing against real SPHEREx images.",
        },
        {
          text: "No AI generates, alters or interprets any image, measurement or detection you see. The pictures are SPHEREx data as released by NASA/IPAC, processed by the steps on the Methods page; the brightness, spectra and “What changed” results come from that code, not from an AI. Scientific statements were checked against the data or published sources, and the team reviews every flagged candidate by hand.",
        },
      ],
    },
    {
      id: "credits",
      title: "Credits",
      items: [
        {
          text: "This publication makes use of data products from the Spectro-Photometer for the History of the Universe, Epoch of Reionization and Ices Explorer (SPHEREx), which is a joint project of the Jet Propulsion Laboratory and the California Institute of Technology, and is funded by the National Aeronautics and Space Administration. Data from the NASA/IPAC Infrared Science Archive (IRSA).",
        },
        {
          text: "Known solar-system objects: SkyBoT, IMCCE, Paris Observatory. Sky map: Aladin Lite (open source, GPL-3, https://github.com/cds-astro/aladin-lite), CDS, Strasbourg Astronomical Observatory, with DSS2, 2MASS and AllWISE surveys served by NASA/IPAC IRSA. Name lookup: Sesame (CDS) via its CfA Harvard and IDIA mirrors. Star positions: SIMBAD, CDS.",
        },
        {
          text: "This is not a NASA website, and NASA does not endorse it. It was made by participants in the NASA Space Apps Challenge.",
        },
      ],
    },
  ],
};

const es = {
  title: "Acerca de",
  lead:
    "SPHEREx Star Gazing permite a cualquiera pasar las imágenes de SPHEREx de la NASA de una misma zona del cielo y ver qué cambió: cometas y asteroides cruzando entre las estrellas, las estrellas que más rápido se mueven, estrellas que brillan y se apagan, y los colores infrarrojos que dicen de qué están hechas las cosas.",
  sections: [
    {
      id: "challenge",
      title: "Por qué lo hicimos",
      items: [
        {
          text: "Lo hicimos para el NASA Space Apps Challenge 2026, “Planet X and SPHEREx”. Desde 2025 SPHEREx cartografía todo el cielo cada seis meses en 102 colores de luz infrarroja, muchísimas más imágenes de las que nadie podría revisar solo. En 1930 Clyde Tombaugh descubrió Plutón alternando entre fotografías de las mismas estrellas tomadas con días de diferencia; esta web pone ese mismo método, y los datos de SPHEREx, en manos de todos.",
        },
      ],
    },
    { id: "team", title: "Equipo", items: [] },
    {
      id: "ai",
      title: "Cómo usamos la IA",
      items: [
        {
          text: "Usamos un asistente de IA (Claude, de Anthropic) mientras construíamos esta web: para ayudar a escribir y revisar el código, redactar y corregir las explicaciones, traducirlas al español y comprobar el procesado de los datos con imágenes reales de SPHEREx.",
        },
        {
          text: "Ninguna IA genera, modifica ni interpreta las imágenes, medidas o detecciones que ves. Las imágenes son datos de SPHEREx tal como los publica NASA/IPAC, procesados con los pasos de la página de Métodos; el brillo, los espectros y los resultados de “Qué cambió” salen de ese código, no de una IA. Las afirmaciones científicas se comprobaron con los datos o con fuentes publicadas, y el equipo revisa a mano cada candidato señalado.",
        },
      ],
    },
    {
      id: "credits",
      title: "Créditos",
      items: [
        {
          text: "Esta publicación usa productos de datos del Spectro-Photometer for the History of the Universe, Epoch of Reionization and Ices Explorer (SPHEREx), un proyecto conjunto del Jet Propulsion Laboratory y el California Institute of Technology, financiado por la National Aeronautics and Space Administration. Datos del Archivo Científico Infrarrojo NASA/IPAC (IRSA).",
        },
        {
          text: "Objetos conocidos del sistema solar: SkyBoT, IMCCE, Observatorio de París. Mapa del cielo: Aladin Lite (código abierto, GPL-3, https://github.com/cds-astro/aladin-lite), CDS, Observatorio Astronómico de Estrasburgo, con los mapas DSS2, 2MASS y AllWISE servidos por NASA/IPAC IRSA. Búsqueda de nombres: Sesame (CDS) a través de sus espejos de CfA Harvard e IDIA. Posiciones de estrellas: SIMBAD, CDS.",
        },
        {
          text: "Esta no es una web de la NASA, y la NASA no la respalda. La hicieron participantes del NASA Space Apps Challenge.",
        },
      ],
    },
  ],
};

export default { en, es };
