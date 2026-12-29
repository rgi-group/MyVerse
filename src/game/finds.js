// What the scanner says about the rocks and the plants of a world. Each fact is about the thing
// it is shown with: a rock never gets a fact about trees, nor an imagined plant one about its planet.
const ROCKS = {
  'sol:Earth': 'The oldest rocks found on Earth are about four billion years old.', 'sol:Mars': 'Mars is red because its dust is rusty iron.',
  'sol:Venus': 'Venus rock is hot enough to melt lead.', 'sol:Mercury': 'Mercury is covered in craters, like our Moon.',
  'sol:Moon': 'Astronauts brought Moon rocks home. They are billions of years old.', 'sol:Io': 'Io has more active volcanoes than any other world we know.',
  'sol:Europa': 'Scientists think a salty ocean hides under the ice of Europa.', 'sol:Titan': 'Titan has rivers and lakes of liquid methane, not water.',
}
export const scanFacts = (id) => ({
  rock: ROCKS[id] ?? 'Rocks are made of minerals, on every rocky world.',
  tree: id === 'sol:Earth' ? 'Real trees make much of the oxygen we breathe.' : 'Plants use light to make their food.',
})
