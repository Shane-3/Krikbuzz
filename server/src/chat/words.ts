/**
 * What the local filter blocks. It contains offensive words, because it has to.
 *
 * Each entry is a whole word or phrase, so "Dickwella" and "Scunthorpe" pass. `~` allows any ending.
 * Repeated letters are matched already ("biiitch"), so list each word once, with its double letters.
 * Left out on purpose, because clean talk uses them: "chakka" (a six in Hindi), "kutti" (small in
 * Tamil), "otha" alone (one, in Tamil), "sunni", "kill" alone, "balls". Mild words such as "shit" are
 * blocked only when aimed at a person. The AI check judges what a list cannot.
 */
const ENGLISH = `
fuck~, fuk, fuking, fck, fcking, fcuk~, phuck~, motherfuck~, mofo, bitch, bitches, bitchy, biatch, bastard~,
asshole~, arsehole~, dumbass, jackass, dick, dicks, dickhead~, prick, pricks, cock, cocksucker~, cunt~, twat~,
wanker~, pussy, pussies, slut~, whore~, faggot~, fag, fags, nigger~, nigga~, retard, retards, retarded,
paki, pakis, chink, chinks, shithead~, piece of shit, you are shit, eat shit,
suck my~, blowjob~, send nudes, send me nudes, rapist~, rape you, rape her,
kys, kill yourself, i will kill you, i'll kill you, go die, hope you die`;

const HINDI = `
madarchod~, maderchod~, behenchod~, bhenchod~, behnchod~, bahenchod~, benchod~, bhosdi~, bhosda~, bhosad~,
bsdk, bkl, chutiy~, chutya~, chootiya~, chut, choot, gandu~, gaandu~, gand, gaand, lund, lauda, laude, lawda,
lawde, lodu, randi, harami~, haramkhor~, haramzad~, kamina, kamine, kutta, kutte, kutiya, jhaat~, jhant~,
चूतिय~, मादरचोद~, बहनचोद~, भोसड~, रंडी, गांडू, हरामी`;

const TAMIL = `
thevidiya~, thevdiya~, thevudiya~, thevadiya~, punda, pundai, oombu~, ommala~, ngotha, ongotha, otha dei,
koothi~, koodhi~, naaye, mayiru~, mairu~, mayir,
தேவிடியா~, புண்டை~, ஓத்தா, ஒம்மால, கூதி, மயிரு~`;

export const ABUSE = `${ENGLISH},${HINDI},${TAMIL}`.split(",").map((entry) => entry.trim());

/**
 * Blocked wherever they appear, even across spaces ("fu ck", "madar chod"). Only strings that clean
 * text does not form by chance: "grand innings" already contains "randi".
 */
export const ABUSE_ANYWHERE = ["fuck", "madarchod", "behenchod", "bhenchod", "bhosdi", "chutiya", "thevidiya", "thevdiya"];
