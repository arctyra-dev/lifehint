/** Presentation labels only; source classifications are preserved, not inferred. */
const labels: Record<string, string> = {
  strength: 'Styrke', stretching: 'Tøying', cardio: 'Kondisjon', mobility: 'Bevegelighet', balance: 'Balanse', other: 'Annet',
  beginner: 'Nybegynner', intermediate: 'Middels', advanced: 'Viderekommen',
  push: 'Press', pull: 'Trekk', static: 'Statisk', dynamic: 'Dynamisk', compound: 'Flerleddsøvelse', isolation: 'Isolasjonsøvelse',
  barbell: 'Vektstang', dumbbell: 'Manualer', cable: 'Kabel', machine: 'Apparat', kettlebell: 'Kettlebell', band: 'Strikk',
  bodyweight: 'Kroppsvekt', bench: 'Benk', none: 'Uten utstyr',
  back: 'Rygg', chest: 'Bryst', shoulders: 'Skuldre', arms: 'Armer', legs: 'Bein', core: 'Kjerne', full_body: 'Hele kroppen',
  pectoralis_major: 'Bryst', anterior_deltoid: 'Fremre skulder', deltoids: 'Skuldre', triceps: 'Triceps', biceps: 'Biceps',
  latissimus_dorsi: 'Brede ryggmuskel', trapezius: 'Kappemuskel', rhomboids: 'Rombemuskler', erector_spinae: 'Ryggstrekkere',
  gluteus_maximus: 'Store setemuskel', gluteus_medius: 'Midtre setemuskel', hamstrings: 'Bakside lår', quadriceps: 'Forside lår',
  rectus_abdominis: 'Rette magemuskler', obliques: 'Skrå magemuskler', calves: 'Legger', forearms: 'Underarmer',
  hypertrophy: 'Muskelvekst', power: 'Eksplosivitet', endurance: 'Utholdenhet', flexibility: 'Fleksibilitet',
};

export function exerciseLabel(value: string) {
  return labels[value] ?? value.replaceAll('_', ' ').replace(/^./, character => character.toUpperCase());
}
