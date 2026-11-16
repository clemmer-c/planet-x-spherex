// The Methods page: where the data comes from, what the site does to it, and what it can't do.
// Keep this in step with the code: each item names the file that does the work.
// Sections: { id, title, intro?, items: [{ term?, text }] }. Text may use **bold** and _italic_.

const en = {
  title: "Methods",
  lead:
    "Everything on this site is made on the fly from public data, when you ask for it. This page says where the data comes from, what we do to it, and where the results stop being trustworthy.",
  sections: [
    {
      id: "sources",
      title: "Data sources",
      items: [
        {
          term: "SPHEREx images",
          text: "Level-2 spectral images from SPHEREx's Data Release 1 and Quick Release 3 (collections spherex_dr1 and spherex_qr3; IRSA retired the Quick Release 2 search in November 2026), from the NASA/IPAC Infrared Science Archive (IRSA). An exposure found in both keeps its newest processing. We find them with IRSA's Simple Image Access (SIA v2) service and download small cutouts with its cutout service, keeping the IMAGE, FLAGS, VARIANCE and ZODI extensions and the per-pixel wavelength table (WCS-WAVE). New data appears weekly.",
        },
        {
          term: "Moving objects",
          text: "IRSA's Moving Object Search Tool (MOST) lists every SPHEREx exposure that caught a comet, asteroid or planet, with its predicted position from JPL orbits.",
        },
        {
          term: "Known asteroids and comets",
          text: "SkyBoT (IMCCE, Paris Observatory) lists the catalogued solar-system objects inside any picture at the moment it was taken, with their predicted brightness.",
        },
        {
          term: "Sky map",
          text: "Aladin Lite v3 (CDS, Strasbourg; open source, GPL-3), served by this site, with DSS2 colour, 2MASS and AllWISE backgrounds. Since CDS's servers went offline after a cybersecurity incident in November 2026, the backgrounds come from NASA/IPAC IRSA's copies and object names are looked up with Sesame on CDS's listed mirrors (CfA Harvard first). The featured stars' positions come from SIMBAD, moved to 2026.0 with their proper motions.",
        },
      ],
    },
    {
      id: "steps",
      title: "Processing steps",
      items: [
        {
          term: "Pictures",
          text: "The zodiacal light model (ZODI) is subtracted, each cutout is rotated so north is up and east is left, and every frame in a sequence uses one brightness scale (an asinh stretch measured on the first frame), so a change you see is in the sky, not the display. Holes where a star overflowed the detector are filled from their neighbours for display only. Pixels are drawn sharp: one SPHEREx pixel is 6.15″. _backend/app/services/fits_render.py_",
        },
        {
          term: "Wavelength",
          text: "SPHEREx's filters change colour across each detector, so every pixel sees its own wavelength. We read it for the exact spot you're looking at from each image's wavelength table. _fits_render.wavelength_at_",
        },
        {
          term: "102 channels",
          text: "Each band is cut into 17 channels evenly spaced in log(wavelength), 102 in all. For a chosen channel, every visit shows the image whose filter saw the target closest to that wavelength, estimated from the image outline (within 1.5% of the measured value, checked on 3I/ATLAS frames in bands 1, 3 and 4), and the readout gives the exact wavelength and the gap. _frontend/src/lib/channels.js_",
        },
        {
          term: "Alignment",
          text: "Every picture is resampled north up from its own sky coordinates. Any offset left between frames of a fixed patch is then measured on the stars (a cross-correlation of the cleaned pictures, with a Gaussian fit to the peak: better than 0.05 pixel on test star fields) and removed in the same resampling, if the match is clear and the offset under 2 pixels. Pictures are lined up with the sequence's first frame; colour channels with each other; frames in “What changed” with the usual sky, which is itself stacked from aligned frames. _services/align.py_",
        },
        {
          term: "Colour maps",
          text: "Single-band pictures arrive as lossless 8-bit greyscale PNGs with one shared brightness scale. The Inferno colour map (matplotlib) is applied in the browser to the decoded pixels; the data is unchanged. _frontend/src/lib/colormaps.js_",
        },
        {
          term: "Moving through this view",
          text: "For a fixed patch of sky, SkyBoT is asked about up to 8 moments spread through the sequence; objects seen at several moments are drawn as tracks, and each known object gets an arrow along its predicted motion (SkyBoT's rates). _frontend/src/lib/motion.js_",
        },
        {
          term: "Colour pictures",
          text: "Bands 5, 3 and 1 as red, green and blue, each from the image nearest in time (within a week), each balanced separately. _services/color.py_",
        },
        {
          term: "What changed",
          text: "For each frame we build the usual sky: the median of the same patch from SPHEREx's other visits, more than 10 days away (or, if there are none yet, frames of the same visit at least 2 hours apart), each scaled to match the frame. The difference shows orange where something is brighter than usual and blue where it's fainter. Leftovers stronger than 7 times the local noise are listed; those sitting on bright stars are ignored (every frame sees stars at a slightly different wavelength), and those within reach of a known object from SkyBoT are labelled as that object. _services/difference.py_",
        },
        {
          term: "Brightness over time",
          text: "Aperture photometry: the light inside a 2.5-pixel (15″) circle, minus the sky level from a 5–9 pixel ring (sigma-clipped), converted from MJy/sr to millijanskys. Error bars come from the VARIANCE extension. Frames where the target overflowed the detector are marked “too bright” instead of given a wrong number. _services/photometry.py_",
        },
        {
          term: "Spectrum",
          text: "We choose images of the target at a spread of filter positions in all six bands. The image outline IRSA lists tells us where on the detector the target falls, which predicts the wavelength to within 1.5% (checked against the images' own wavelength tables) without downloading anything. Each chosen image is then measured with the same photometry, at its exact wavelength. For moving objects, only one visit (a few weeks) is used, because their brightness changes as their distance does. _frontend/src/lib/spectrum.js_",
        },
        {
          term: "Flags",
          text: "A flag must be marked in at least 3 frames. The site fits a straight line at steady speed through the marks: it must move at least 1 pixel, stay within 2 pixels of the line, and not match a known object in SkyBoT. What passes is a candidate; the team reviews candidates by hand. Names and notes appear only after the team approves them; visitors' IP addresses are stored only as salted hashes, for rate limiting. _services/flags.py_",
        },
      ],
    },
    {
      id: "limits",
      title: "Known limits",
      items: [
        { text: "**Early data.** Data Release 1 and the weekly Quick Releases are early products; SPHEREx's calibration will improve, and numbers here may change. Nothing on this site is a science-grade measurement." },
        { text: "**Big pixels.** At 6.15″ per pixel, close stars blend together, and a neighbour inside the 15″ circle adds its light to the brightness and spectrum." },
        { text: "**Bright things overflow.** SPHEREx is built for faint targets, so bright stars and asteroids saturate its detectors (in our tests: Mira in every band, Ceres in most images, and parts of Luhman 16's spectrum). Those images are marked \u201ctoo bright\u201d and left out of the charts." },
        { text: "**Each frame is a different wavelength.** A star can look brighter or fainter between frames simply because it was seen at a different wavelength. Compare frames of a similar wavelength before calling it variable." },
        { text: "**Colour bands aren't simultaneous.** The three bands of a colour picture were taken hours to days apart; moving things show in one colour only." },
        { text: "**The usual sky needs other visits.** Early in the mission some spots have only one visit, so “What changed” compares frames hours apart and slow movers can partly cancel out." },
        { text: "**Predicted positions.** The ring around a moving object is where its orbit says it should be; for poorly known orbits it can be off by a few pixels." },
        { text: "**Spot spectra mix dates.** A fixed spot's spectrum combines sky passes months apart; for a variable star the passes are coloured separately so you can tell." },
        { text: "**Candidates aren't discoveries.** Only catalogued objects are checked. A real new object needs follow-up observations and a report to the Minor Planet Center." },
        { text: "**Free hosting.** The server runs on a free plan: the first request after a quiet spell can take longer, and images are fetched from IRSA the first time anyone asks for them. To soften this, simultaneous requests for one picture share one download and one render, finished pictures are kept in memory, and your browser keeps every picture it has shown (service worker) so replays and return visits are instant." },
        { text: "**Alignment needs stars.** In fields that are mostly nebula, or nearly empty, the offset can't be measured reliably; those frames are shown as recorded, and the readout says so." },
      ],
    },
    {
      id: "software",
      title: "Software",
      items: [
        {
          text: "Backend: Python, FastAPI, astropy, NumPy, httpx, Postgres (Neon) for the Discovery log. Frontend: React, Vite, Aladin Lite, gifenc for GIF export; pictures are decoded ahead of time and drawn on a canvas, with zoom and pan. Tests run with pytest and Node's test runner.",
        },
      ],
    },
  ],
};

const es = {
  title: "Métodos",
  lead:
    "Todo lo que ves en esta web se genera al momento a partir de datos públicos, cuando lo pides. Esta página explica de dónde vienen los datos, qué hacemos con ellos y hasta dónde se puede confiar en los resultados.",
  sections: [
    {
      id: "sources",
      title: "Fuentes de datos",
      items: [
        {
          term: "Imágenes de SPHEREx",
          text: "Imágenes espectrales de nivel 2 de la Data Release 1 y la Quick Release 3 de SPHEREx (colecciones spherex_dr1 y spherex_qr3; IRSA retiró la búsqueda de la Quick Release 2 en noviembre de 2026), del Archivo Científico Infrarrojo NASA/IPAC (IRSA). Las encontramos con el servicio Simple Image Access (SIA v2) de IRSA y descargamos recortes pequeños con su servicio de recortes, conservando las extensiones IMAGE, FLAGS, VARIANCE y ZODI y la tabla de longitud de onda por píxel (WCS-WAVE). Una exposición que aparece en ambas conserva su procesado más reciente. Cada semana llegan datos nuevos.",
        },
        {
          term: "Objetos en movimiento",
          text: "La herramienta Moving Object Search Tool (MOST) de IRSA lista cada exposición de SPHEREx que captó un cometa, asteroide o planeta, con su posición prevista según las órbitas del JPL.",
        },
        {
          term: "Asteroides y cometas conocidos",
          text: "SkyBoT (IMCCE, Observatorio de París) lista los objetos catalogados del sistema solar que había dentro de cada imagen en el momento en que se tomó, con su brillo previsto.",
        },
        {
          term: "Mapa del cielo",
          text: "Aladin Lite v3 (CDS, Estrasburgo; código abierto, GPL-3), servido por esta web, con fondos de DSS2 en color, 2MASS y AllWISE. Desde que los servidores del CDS quedaron fuera de servicio tras un incidente de ciberseguridad en noviembre de 2026, los fondos vienen de las copias de NASA/IPAC IRSA y los nombres se buscan con Sesame en los espejos que indica el CDS (primero CfA Harvard). Las posiciones de las estrellas destacadas vienen de SIMBAD, llevadas a 2026,0 con sus movimientos propios.",
        },
      ],
    },
    {
      id: "steps",
      title: "Pasos del procesado",
      items: [
        {
          term: "Imágenes",
          text: "Se resta el modelo de luz zodiacal (ZODI), cada recorte se gira para que el norte quede arriba y el este a la izquierda, y todas las imágenes de una secuencia usan una misma escala de brillo (un estiramiento asinh medido en la primera imagen), así que un cambio que veas está en el cielo, no en la pantalla. Los huecos donde una estrella saturó el detector se rellenan con sus vecinos solo para verlos. Los píxeles se dibujan nítidos: un píxel de SPHEREx mide 6,15″. _backend/app/services/fits_render.py_",
        },
        {
          term: "Longitud de onda",
          text: "Los filtros de SPHEREx cambian de color a lo largo de cada detector, así que cada píxel ve su propia longitud de onda. La leemos para el punto exacto que estás mirando en la tabla de longitud de onda de cada imagen. _fits_render.wavelength_at_",
        },
        {
          term: "102 canales",
          text: "Cada banda se divide en 17 canales espaciados por igual en log(longitud de onda), 102 en total. Para el canal elegido, cada visita muestra la imagen cuyo filtro vio el objetivo más cerca de esa longitud de onda, estimada a partir del contorno de la imagen (con un 1,5% de diferencia como máximo respecto al valor medido, comprobado con imágenes de 3I/ATLAS en las bandas 1, 3 y 4), y la lectura da la longitud de onda exacta y la diferencia. _frontend/src/lib/channels.js_",
        },
        {
          term: "Alineación",
          text: "Cada imagen se remuestrea con el norte arriba a partir de sus propias coordenadas. El desfase que queda entre imágenes de una zona fija se mide después con las estrellas (correlación cruzada de las imágenes limpias, con un ajuste gaussiano del pico: mejor que 0,05 píxeles en campos de prueba) y se elimina en el mismo remuestreo, si la coincidencia es clara y el desfase es menor de 2 píxeles. Las imágenes se alinean con la primera de la secuencia; los canales de color entre sí; y en «Qué cambió», cada imagen con el cielo habitual, que a su vez se apila con imágenes alineadas. _services/align.py_",
        },
        {
          term: "Escalas de color",
          text: "Las imágenes de una banda llegan como PNG en escala de grises de 8 bits sin pérdida, con una escala de brillo común. La escala Inferno (de matplotlib) se aplica en el navegador a los píxeles ya decodificados; los datos no cambian. _frontend/src/lib/colormaps.js_",
        },
        {
          term: "Lo que se mueve por esta vista",
          text: "Para una zona fija del cielo, se consulta SkyBoT en hasta 8 momentos repartidos por la secuencia; los objetos vistos en varios momentos se dibujan como trayectorias, y cada objeto conocido lleva una flecha en la dirección de su movimiento previsto (las velocidades de SkyBoT). _frontend/src/lib/motion.js_",
        },
        {
          term: "Imágenes en color",
          text: "Las bandas 5, 3 y 1 en rojo, verde y azul, cada una de la imagen más cercana en el tiempo (a menos de una semana) y equilibrada por separado. _services/color.py_",
        },
        {
          term: "Qué cambió",
          text: "Para cada imagen construimos el cielo habitual: la mediana de la misma zona en las otras visitas de SPHEREx, a más de 10 días (o, si aún no las hay, imágenes de la misma visita separadas al menos 2 horas), cada una ajustada a la imagen. La diferencia muestra en naranja lo que está más brillante de lo habitual y en azul lo que está más débil. Se listan los restos más fuertes que 7 veces el ruido local; se ignoran los que caen sobre estrellas brillantes (cada imagen ve las estrellas en una longitud de onda un poco distinta) y los que están cerca de un objeto conocido de SkyBoT se señalan como ese objeto. _services/difference.py_",
        },
        {
          term: "Brillo a lo largo del tiempo",
          text: "Fotometría de apertura: la luz dentro de un círculo de 2,5 píxeles (15″), menos el nivel del cielo medido en un anillo de 5 a 9 píxeles (con recorte sigma), convertida de MJy/sr a milijanskys. Las barras de error vienen de la extensión VARIANCE. Las imágenes en las que el objetivo saturó el detector se marcan como “demasiado brillante” en vez de dar un número erróneo. _services/photometry.py_",
        },
        {
          term: "Espectro",
          text: "Elegimos imágenes del objetivo en posiciones repartidas del filtro en las seis bandas. El contorno de la imagen que da IRSA indica en qué parte del detector cae el objetivo, lo que predice la longitud de onda con un error menor del 1,5 % (comprobado con las tablas de longitud de onda de las propias imágenes) sin descargar nada. Después cada imagen elegida se mide con la misma fotometría, en su longitud de onda exacta. Para los objetos en movimiento se usa una sola visita (unas semanas), porque su brillo cambia con su distancia. _frontend/src/lib/spectrum.js_",
        },
        {
          term: "Señales",
          text: "Una señal tiene que estar marcada en al menos 3 imágenes. La web ajusta una línea recta a velocidad constante por las marcas: el objeto debe moverse al menos 1 píxel, no apartarse más de 2 píxeles de la línea y no coincidir con un objeto conocido en SkyBoT. Lo que pasa la prueba es un candidato; el equipo revisa los candidatos a mano. Los nombres y notas solo aparecen cuando el equipo los aprueba; las direcciones IP de los visitantes solo se guardan como resúmenes cifrados con sal, para limitar envíos. _services/flags.py_",
        },
      ],
    },
    {
      id: "limits",
      title: "Límites conocidos",
      items: [
        { text: "**Datos tempranos.** La Data Release 1 y las Quick Releases semanales son productos preliminares; la calibración de SPHEREx mejorará y los números de aquí pueden cambiar. Nada en esta web es una medida de calidad científica." },
        { text: "**Píxeles grandes.** Con 6,15″ por píxel, las estrellas cercanas se mezclan, y una vecina dentro del círculo de 15″ suma su luz al brillo y al espectro." },
        { text: "**Lo brillante satura.** SPHEREx está hecho para objetos débiles, así que las estrellas y asteroides brillantes saturan sus detectores (en nuestras pruebas: Mira en todas las bandas, Ceres en la mayoría de las imágenes y partes del espectro de Luhman 16). Esas imágenes se marcan como \u201cdemasiado brillante\u201d y quedan fuera de las gráficas." },
        { text: "**Cada imagen es una longitud de onda distinta.** Una estrella puede parecer más brillante o más débil entre imágenes solo porque se vio en otra longitud de onda. Compara imágenes de longitud de onda parecida antes de decir que es variable." },
        { text: "**Las bandas de color no son simultáneas.** Las tres bandas de una imagen en color se tomaron con horas o días de diferencia; lo que se mueve sale en un solo color." },
        { text: "**El cielo habitual necesita otras visitas.** Al principio de la misión algunos puntos solo tienen una visita, así que “Qué cambió” compara imágenes separadas por horas y los objetos lentos pueden anularse en parte." },
        { text: "**Posiciones previstas.** El anillo alrededor de un objeto en movimiento marca dónde dice su órbita que debería estar; en órbitas poco conocidas puede desviarse unos píxeles." },
        { text: "**Los espectros de un punto mezclan fechas.** El espectro de un punto fijo combina pasadas por el cielo separadas por meses; en una estrella variable las pasadas se colorean aparte para distinguirlas." },
        { text: "**Un candidato no es un descubrimiento.** Solo se comprueban los objetos catalogados. Un objeto nuevo de verdad necesita observaciones de seguimiento y un informe al Minor Planet Center." },
        { text: "**Alojamiento gratuito.** El servidor usa un plan gratuito: la primera petición tras un rato sin uso puede tardar más, y las imágenes se piden a IRSA la primera vez que alguien las solicita. Para suavizarlo, las peticiones simultáneas de una misma imagen comparten una descarga y un procesado, las imágenes terminadas se guardan en memoria, y tu navegador conserva cada imagen que ha mostrado (service worker), así que repetir una secuencia o volver es instantáneo." },
        { text: "**La alineación necesita estrellas.** En campos que son casi todo nebulosa, o casi vacíos, el desfase no se puede medir con fiabilidad; esas imágenes se muestran tal como se tomaron y la lectura lo indica." },
      ],
    },
    {
      id: "software",
      title: "Software",
      items: [
        {
          text: "Servidor: Python, FastAPI, astropy, NumPy, httpx y Postgres (Neon) para el Registro de descubrimientos. Web: React, Vite, Aladin Lite y gifenc para exportar GIF; las imágenes se decodifican por adelantado y se dibujan en un canvas, con zoom y desplazamiento. Las pruebas usan pytest y el ejecutor de pruebas de Node.",
        },
      ],
    },
  ],
};

export default { en, es };
