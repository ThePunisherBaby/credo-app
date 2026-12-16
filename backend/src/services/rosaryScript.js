// rosaryScript.js — Single source of truth for every spoken Rosary segment.
// Each segment is pre-generated ONCE with ElevenLabs (eleven_multilingual_v2) and bundled as
// backend/src/assets/rosary/<file>. The server never synthesizes Rosary voices at runtime.
//
// voice: 'leader'   -> Guía (voz masculina, español latino)
// voice: 'response' -> Respuesta (voz femenina, español latino)

const ROSARY_VOICES = {
  leader: { id: 'htFfPSZGJwjBv1CL0aMD', label: 'Antonio (Guía)' },
  response: { id: 'qBvury71WUJfVeT1STkG', label: 'Samanta (Respuesta)' },
};

const MYSTERY_META = {
  joyful: {
    key: 'joyful',
    name: 'Misterios Gozosos',
    daysLabel: 'Lunes, Sábados y Domingos de Adviento/Navidad',
    list: [
      'Primer Misterio Gozoso: La Encarnación del Hijo de Dios en el seno purísimo de la Virgen María. Meditemos en el sí humilde de María: He aquí la esclava del Señor, hágase en mí según tu palabra.',
      'Segundo Misterio Gozoso: La Visitación de Nuestra Señora a su prima Santa Isabel. María lleva a Jesús en su vientre y llena de alegría y del Espíritu Santo el hogar de Isabel.',
      'Tercer Misterio Gozoso: El Nacimiento del Niño Jesús en el portal de Belén. El Verbo de Dios se hace niño pobre y humilde para salvarnos y traernos la paz verdadera.',
      'Cuarto Misterio Gozoso: La Presentación del Niño Jesús en el Templo y la Purificación de Nuestra Señora. Simeón reconoce al Mesías como Luz para alumbrar a las naciones.',
      'Quinto Misterio Gozoso: El Niño Jesús perdido y hallado en el Templo entre los doctores de la Ley. Jesús nos recuerda que debemos ocuparnos primero de las cosas del Padre celestial.',
    ],
  },
  sorrowful: {
    key: 'sorrowful',
    name: 'Misterios Dolorosos',
    daysLabel: 'Martes, Viernes y Domingos de Cuaresma',
    list: [
      'Primer Misterio Doloroso: La Oración y Agonía de Nuestro Señor Jesucristo en el Huerto de Getsemaní. Padre, si es posible, pase de mí este cáliz; pero no se haga mi voluntad, sino la tuya.',
      'Segundo Misterio Doloroso: La Flagelación de Nuestro Señor Jesucristo atado a la columna. Por sus llagas hemos sido sanados y reconciliados con Dios.',
      'Tercer Misterio Doloroso: La Coronación de espinas de Nuestro Señor Jesucristo. Jesús acepta la humillación por amor para reinar en nuestros corazones con misericordia.',
      'Cuarto Misterio Doloroso: Nuestro Señor Jesucristo carga con la Cruz camino del monte Calvario. El que quiera venir en pos de mí, tome su cruz de cada día y sígame.',
      'Quinto Misterio Doloroso: La Crucifixión y Muerte de Nuestro Señor Jesucristo en la Cruz. Padre, perdónalos porque no saben lo que hacen. En tus manos encomiendo mi espíritu.',
    ],
  },
  glorious: {
    key: 'glorious',
    name: 'Misterios Gloriosos',
    daysLabel: 'Miércoles y Domingos (Tiempo Ordinario y Pascua)',
    list: [
      'Primer Misterio Glorioso: La Triunfante Resurrección de Nuestro Señor Jesucristo. Cristo ha vencido a la muerte y nos abre las puertas de la vida eterna.',
      'Segundo Misterio Glorioso: La Admirable Ascensión de Nuestro Señor Jesucristo al Cielo. Jesús sube al Padre y nos promete estar con nosotros todos los días hasta el fin del mundo.',
      'Tercer Misterio Glorioso: La Venida del Espíritu Santo sobre María Santísima y los Apóstoles en Pentecostés. Ven, Espíritu Santo, llena los corazones de tus fieles y enciende en ellos el fuego de tu amor.',
      'Cuarto Misterio Glorioso: La Asunción de la Santísima Virgen María en cuerpo y alma al Cielo. María, llena de gracia, es recibida en la gloria celestial por su Hijo Jesucristo.',
      'Quinto Misterio Glorioso: La Coronación de María Santísima como Reina y Madre de todo lo creado. Bajo tu amparo nos acogemos, Santa Madre de Dios.',
    ],
  },
  luminous: {
    key: 'luminous',
    name: 'Misterios Luminosos',
    daysLabel: 'Jueves · Misterios de la Luz',
    list: [
      'Primer Misterio Luminoso: El Bautismo de Jesús en el río Jordán. Los cielos se abren y la voz del Padre proclama: Este es mi Hijo amado, en quien me complazco.',
      'Segundo Misterio Luminoso: La Autorrevelación de Jesús en las bodas de Caná. María nos dice hoy como a los sirvientes: Hagan todo lo que Él les diga.',
      'Tercer Misterio Luminoso: El Anuncio del Reino de Dios invitando a la conversión y al perdón de los pecados. El tiempo se ha cumplido y el Reino de Dios está cerca; conviértanse y crean en el Evangelio.',
      'Cuarto Misterio Luminoso: La Transfiguración de Nuestro Señor Jesucristo en el monte Tabor. Su rostro resplandeció como el sol mostrando la gloria divina a Pedro, Santiago y Juan.',
      'Quinto Misterio Luminoso: La Institución de la Santísima Eucaristía en la Última Cena. Tomad y comed, esto es mi Cuerpo; tomad y bebed, esta es mi Sangre entregada por ustedes.',
    ],
  },
};

const DAYS_SPOKEN = {
  joyful: 'los lunes, los sábados y los domingos de Adviento y Navidad',
  sorrowful: 'los martes, los viernes y los domingos de Cuaresma',
  glorious: 'los miércoles y los domingos del Tiempo Ordinario y de Pascua',
  luminous: 'los jueves',
};

const COMMON_SEGMENTS = [
  {
    file: 'sign_credo.mp3',
    voice: 'leader',
    text: 'Por la señal de la Santa Cruz, de nuestros enemigos, líbranos Señor, Dios nuestro. En el nombre del Padre, y del Hijo, y del Espíritu Santo. Amén. Creo en Dios, Padre Todopoderoso, Creador del cielo y de la tierra. Creo en Jesucristo, su único Hijo, Nuestro Señor, que fue concebido por obra y gracia del Espíritu Santo, nació de Santa María Virgen, padeció bajo el poder de Poncio Pilato, fue crucificado, muerto y sepultado, descendió a los infiernos, al tercer día resucitó de entre los muertos, subió a los cielos y está sentado a la derecha de Dios, Padre Todopoderoso. Desde allí ha de venir a juzgar a vivos y muertos.',
  },
  {
    file: 'contrition_resp.mp3',
    voice: 'response',
    text: 'Creo en el Espíritu Santo, la santa Iglesia católica, la comunión de los santos, el perdón de los pecados, la resurrección de la carne y la vida eterna. Amén. Señor mío, Jesucristo, Dios y Hombre verdadero, me pesa de todo corazón haber pecado, porque he merecido el infierno y he perdido el cielo, y sobre todo porque te ofendí a ti, que eres bondad infinita. Propongo firmemente, con tu gracia, enmendarme y evitar las ocasiones de pecado. Amén.',
  },
  {
    file: 'pn_leader.mp3',
    voice: 'leader',
    text: 'Padre nuestro, que estás en el cielo, santificado sea tu Nombre; venga a nosotros tu Reino; hágase tu voluntad en la tierra como en el cielo.',
  },
  {
    file: 'pn_resp.mp3',
    voice: 'response',
    text: 'Danos hoy nuestro pan de cada día; perdona nuestras ofensas, como también nosotros perdonamos a los que nos ofenden; no nos dejes caer en la tentación, y líbranos del mal. Amén.',
  },
  {
    file: 'ave_leader.mp3',
    voice: 'leader',
    text: 'Dios te salve, María, llena eres de gracia, el Señor es contigo. Bendita tú eres entre todas las mujeres, y bendito es el fruto de tu vientre, Jesús.',
  },
  {
    file: 'ave_resp.mp3',
    voice: 'response',
    text: 'Santa María, Madre de Dios, ruega por nosotros, pecadores, ahora y en la hora de nuestra muerte. Amén.',
  },
  {
    file: 'gloria_leader.mp3',
    voice: 'leader',
    text: 'Gloria al Padre, y al Hijo, y al Espíritu Santo.',
  },
  {
    file: 'gloria_resp.mp3',
    voice: 'response',
    text: 'Como era en el principio, ahora y siempre, por los siglos de los siglos. Amén. María, Madre de gracia y Madre de misericordia, en la vida y en la muerte ampáranos, gran Señora. Oh Jesús mío, perdona nuestros pecados, líbranos del fuego del infierno, lleva al cielo a todas las almas, especialmente a las más necesitadas de tu divina misericordia. Amén.',
  },
  {
    file: 'salve.mp3',
    voice: 'leader',
    text: 'Para concluir nuestro Santo Rosario, rezamos juntos la Salve. Dios te salve, Reina y Madre de misericordia, vida, dulzura y esperanza nuestra; Dios te salve. A ti llamamos los desterrados hijos de Eva; a ti suspiramos, gimiendo y llorando, en este valle de lágrimas. Ea, pues, Señora, abogada nuestra, vuelve a nosotros esos tus ojos misericordiosos; y después de este destierro, muéstranos a Jesús, fruto bendito de tu vientre. Oh clementísima, oh piadosa, oh dulce siempre Virgen María. Ruega por nosotros, Santa Madre de Dios, para que seamos dignos de alcanzar las promesas de Nuestro Señor Jesucristo. Amén. Que la bendición de Dios Todopoderoso, Padre, Hijo y Espíritu Santo, descienda sobre ustedes y sus familias, y permanezca para siempre. Amén.',
  },
];

const INTERLUDE_SEGMENTS = [
  {
    file: 'interlude_1.mp3',
    voice: 'leader',
    text: 'Estás en sintonía con Credo Radio Rosario, veinticuatro horas, siete días. Te acompañamos con música católica instrumental de oración y meditación mientras llega la hora de nuestro próximo Santo Rosario en comunidad.',
  },
  {
    file: 'interlude_2.mp3',
    voice: 'response',
    text: 'Recuerda nuestros horarios del Santo Rosario en comunidad: todos los días a las siete de la mañana, a las dos de la tarde, a las cuatro de la tarde y a las ocho de la noche, hora de República Dominicana.',
  },
  {
    file: 'interlude_3.mp3',
    voice: 'leader',
    text: 'En cualquier momento también puedes rezar el Rosario de hoy, o elegir los Misterios Gozosos, Dolorosos, Gloriosos o Luminosos desde la pantalla de Oración de Credo.',
  },
  {
    file: 'interlude_4.mp3',
    voice: 'response',
    text: 'Señor Jesús, quédate con nosotros y llena de paz nuestros hogares. Disfruta de esta música católica instrumental para orar en silencio.',
  },
];

function mysterySegments(key) {
  const m = MYSTERY_META[key];
  const intro = {
    file: `intro_${key}.mp3`,
    voice: 'leader',
    text: `Bienvenidos al Santo Rosario de Credo. Hoy meditamos juntos los ${m.name}, que rezamos ${DAYS_SPOKEN[key]}. Dispongamos nuestro corazón en la presencia del Señor y de María Santísima.`,
  };
  const decades = m.list.map((text, i) => ({
    file: `mystery_${key}_${i + 1}.mp3`,
    voice: i % 2 === 0 ? 'leader' : 'response',
    text,
  }));
  return { intro, decades };
}

function allSegments() {
  const out = [...COMMON_SEGMENTS, ...INTERLUDE_SEGMENTS];
  for (const key of Object.keys(MYSTERY_META)) {
    const { intro, decades } = mysterySegments(key);
    out.push(intro, ...decades);
  }
  return out;
}

module.exports = {
  ROSARY_VOICES,
  MYSTERY_META,
  COMMON_SEGMENTS,
  INTERLUDE_SEGMENTS,
  mysterySegments,
  allSegments,
};
