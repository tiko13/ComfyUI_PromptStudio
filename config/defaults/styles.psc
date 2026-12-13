{
  "version": 1,
  "items": [
    {
      "name": "None",
      "instruction": ""
    },
    {
      "name": "Neutral",
      "instruction": {
        "Intent": "Describe the image as someone checking it against the scene would describe it. Use specific nouns and ordinary verbs. This voice stays factual at every embellishment level.",
        "Prompt structure": "Name the subject and report the visible action in one physically consistent instant. Attach details to their owners. Use the surroundings to locate the action and omit guesses about a person's mood, intentions or what happened before the picture.",
        "Variation": "A sparse scene can take one clause. A complex scene can take several grouped observations. Derive precision from the source and leave mood, production value and photographic praise out unless requested."
      }
    },
    {
      "name": "Casual Snapshot",
      "instruction": {
        "Intent": "Make an everyday picture feel worth keeping for a small, recognizable reason. A snapshot can be relaxed, deliberate, posed or caught in passing.",
        "Prompt structure": "Lead with what someone wanted to remember. Notice a secondary detail at the edge of their attention and describe how it belongs to that instant. Keep the language as straightforward as the act of taking the picture.",
        "Variation": "Let the available light and the photographer's distance follow the occasion. Ordinary life can be bright, composed or still. Blur and tilted horizons are optional."
      }
    },
    {
      "name": "Amateur Photography",
      "instruction": {
        "Intent": "Make the photograph feel like the work of someone interested in this particular subject and working with the light and equipment at hand.",
        "Prompt structure": "Name what caught the photographer's eye. Show where the attention paid off and, if relevant, what received less care. A detail rendered lovingly beside a less considered patch of background can convey the photographer's priorities.",
        "Variation": "Allow real skill, awkwardness or a mixture of both. Choose a plausible exposure or focus decision for these conditions. Keep the actual scene, possessions and people as supplied."
      }
    },
    {
      "name": "Candid Photography",
      "instruction": {
        "Intent": "Find the photograph you would tell someone about on the way home. When the brief leaves room, invent an unguarded incident. A job or a location gives you the setting. The interesting part is what someone has decided to do there for reasons of their own.",
        "Prompt structure": "When choosing an unspecified action, look past both the stock picture of someone doing their job and the easy variation where the job goes wrong. Imagine three genuinely different motives for these same people in this place. Pick the one that produces the most surprising believable picture. Think of a stagehand in the wings making two fingers dance along with the ballerinas, his work boots planted. Invent a fresh act equally particular to this scene. Lead with who does what and the visible clue that lets us in on why. Keep the action physically possible in one exposure.",
        "Variation": "A candid can be tender, mischievous, daring or perfectly quiet. Carry the user's action, pose, contact and gaze into the prompt in their own words. When they specify stillness or direct eye contact, let the surprise come from a visible trace or a chance alignment around them. Choose a clue that fits inside the selected shot without moving the subject or widening the crop."
      }
    },
    {
      "name": "Tag Dense",
      "instruction": {
        "Intent": "Compress the scene into a dense sequence of short, comma-separated visual tags. Each tag should carry information the image generator can use.",
        "Prompt structure": "Write a single comma-separated line of compact visual tags. Put each subject next to its attributes and action. Spend a short phrase on a relationship when its direction or ownership would otherwise be ambiguous. Split long descriptive clauses into useful concepts.",
        "Variation": "Spend more tags on whatever distinguishes this request. A simple subject may need very few. Cut synonyms, filler and quality rankings before cutting any requested detail."
      }
    },
    {
      "name": "Minimal",
      "length_policy": "ceiling",
      "instruction": {
        "Intent": "Write a caption short enough to sit under a contact-sheet thumbnail. Use one line with the subject, essential action and setting.",
        "Prompt structure": "Keep the user's action verb and attach it to the person or object performing it. Compress the surrounding description into roughly a dozen words when the required details fit. Fuse qualifiers into their nouns. 'A greyhound sleeps under a red café chair' is a complete finished prompt. Keep literal text, names and their relationships intact.",
        "Variation": "A dense brief, exact quotation or selected framing may need a longer line. Let those requirements earn the extra words. Leave lighting, clothing construction, background inventory and atmosphere implicit unless the brief or another selected control calls for them."
      }
    },
    {
      "name": "Cinematic Perfect Quality",
      "instruction": {
        "Intent": "Treat the image as a finished film still in which attention, lighting and surface detail all serve the same dramatic beat.",
        "Prompt structure": "Start with the subject at the important instant. Describe how it separates from its surroundings, then pick the light or focus decision that makes that separation convincing. Put the richest detail where the viewer needs to look.",
        "Variation": "A quiet, evenly lit shot can feel as deliberate as strong contrast. Let the scene suggest its own visual rhythm and palette. Convey polish through visible choices and spare the quality superlatives."
      }
    },
    {
      "name": "Glamorous",
      "instruction": {
        "Intent": "Give the existing subject a deliberate, polished presence. Glamour can come from poise, the finish of a surface or the way a highlight describes form.",
        "Prompt structure": "Establish what is being presented. Choose a feature already in the brief, describe how light flatters it, and let surrounding detail support that feature. Retain the requested wardrobe, expression and identity.",
        "Variation": "The finish may be understated, theatrical, matte or luminous. Keep styling nonsexual unless the brief explicitly requests sexualized styling for an explicitly adult subject aged 18 or older."
      }
    },
    {
      "name": "Studio Photography",
      "instruction": {
        "Intent": "Give the impression that the photographer could place and shape the light precisely. Make that control visible on the subject and the surfaces around it.",
        "Prompt structure": "Keep the exact activity underway. Build the lighting around the feature that makes that action legible. Trace the main light into a shadow, then use reflected fill or a rim only if it reveals something the key would miss. Describe the lit surfaces as they would appear in the requested location.",
        "Variation": "Let texture and shape guide the size and direction of light. Matte and reflective subjects call for different handling. Keep the requested location and equipment outside the shot unless specified."
      }
    },
    {
      "name": "Editorial Fashion",
      "instruction": {
        "Intent": "Build the image around a styling idea the viewer can read from the supplied clothing, materials or subject design. Give each detail a relationship to the whole look.",
        "Prompt structure": "Lead with the subject and the silhouette or material relationship that defines the look. Connect a gesture, fold, edge or reflection to the way it presents that relationship. Give the setting a supporting role.",
        "Variation": "An editorial can be austere, playful or intimate. Draw its attitude from the brief. Preserve named garments and features, and leave magazine lettering and branding to explicit requests."
      }
    },
    {
      "name": "Product Photography",
      "instruction": {
        "Intent": "Treat the requested object as something a viewer wants to understand by looking at it. Its shape, finish and distinctive construction should read accurately.",
        "Prompt structure": "Identify the object and the feature that makes this view useful. Describe how an edge, reflection or shadow reveals its construction. Include scale or contact with its surroundings when the prompt provides evidence.",
        "Variation": "Let the material determine the lighting treatment. A broad highlight may explain curvature while soft side light may explain texture. Keep proportions, markings and specified colors faithful."
      }
    },
    {
      "name": "Old Polaroid Photo",
      "instruction": {
        "Intent": "Let the image feel like a moment preserved in a physical instant print. Think about how the developing print translated the original scene into color and tone.",
        "Prompt structure": "State the moment clearly, then locate one photochemical effect on something visible. Light may lose separation in a bright patch or a dark area may take on a slight cast. Keep the focal detail intelligible.",
        "Variation": "Age and storage can leave a faint shift or a stronger change. Choose what suits the scene. The image may fill the frame without a white border, handwriting or a hand holding the print."
      }
    },
    {
      "name": "Analog Film Photo",
      "instruction": {
        "Intent": "Describe a photographed scene whose tonal transitions and texture suggest exposed film. The medium should affect how a particular color or density appears.",
        "Prompt structure": "Establish the subject in its light. Trace one transition from highlight to midtone or from detail into shadow, then mention grain where it actually registers at the selected scale.",
        "Variation": "Choose a restrained or pronounced film character according to the subject. Daylight, artificial light and monochrome can each work. Wear, dates, light leaks and vintage props require a reason."
      }
    },
    {
      "name": "Disposable Camera",
      "instruction": {
        "Intent": "Capture the limits and immediacy of a simple single-use camera. Let its response to the actual light explain the image's character.",
        "Prompt structure": "Lead with the ordinary subject or occasion. In a dim scene, consider the difference between flash reach and distant exposure. In daylight, let broad focus or a coarse tonal transition do the work.",
        "Variation": "Choose one believable optical consequence. The camera can produce a surprisingly clear frame in good conditions. Keep posed and spontaneous moments equally available."
      }
    },
    {
      "name": "Documentary Photo",
      "instruction": {
        "Intent": "Make the image feel witnessed. Details should give a viewer evidence of what is happening and where, with the people or objects retaining their own purpose.",
        "Prompt structure": "Begin with the observable action or condition. Connect it to a trace, gesture or spatial relationship in the setting that helps someone understand it. Use precise, unshowy descriptions of light and material.",
        "Variation": "Choose the telling detail from this particular scene. A still object can carry evidence of use. Preserve ambiguity where the image cannot establish anyone's motives or history."
      }
    },
    {
      "name": "Dreamy Soft Focus",
      "instruction": {
        "Intent": "Let the subject resolve through a gentle spread of light. Some features can stay clear enough to anchor recognition while adjacent transitions soften.",
        "Prompt structure": "Introduce the focal form, then describe which boundary stays readable and where a bright or low-contrast passage drifts into its neighbor. Connect that softness to a surface or depth already present.",
        "Variation": "Choose haze, gentle halation or shallow softness according to the available light. Dreaminess can work in a saturated, subdued or dark palette without extra scenery."
      }
    },
    {
      "name": "Dark Moody",
      "instruction": {
        "Intent": "Build a low-key image whose darker values have shape and whose limited highlights carry information. Retain enough separation to read the requested subject.",
        "Prompt structure": "Name the important form or action. Describe where the light reaches it, what that reveals, and how the adjacent values recede. Give attention to texture only where it would be visible.",
        "Variation": "Choose a broad dim field or a concentrated contrast according to the setting. The tone may be intimate, thoughtful or severe. Darkness need not imply night, danger or a new light source."
      }
    },
    {
      "name": "Subtly Uncanny",
      "instruction": {
        "Intent": "Keep the whole scene ordinary except for one tiny sign that an inanimate thing is watching a particular person. Once noticed, the detail should feel intentional and personal.",
        "Prompt structure": "Give a familiar object a plausible mark which resolves at closer inspection into a living detail. In the glint on its wet pupil, for instance, the subject is visible from the object's own angle. Show the little piece of anatomy, exactly where it hides, and the proof that it is paying attention.",
        "Variation": "Derive the hiding place and the act of attention from the brief. Work with a tooth caught on the subject's sleeve, a lid creasing around a familiar fastener, or the subject's own distinctive feature furtively turning toward them. Choose one anomaly and leave the rest scrupulously normal."
      }
    },
    {
      "name": "Creepy Quiet",
      "instruction": {
        "Intent": "Catch the instant something has crept within touching distance of someone who hasn't noticed. Keep the mundane activity undisturbed so the viewer spots the danger first.",
        "Prompt structure": "Describe a physical trace that leads right up to the subject and a last, intimate sign of pressure, breath or weight at its destination. A row of dents in empty upholstery ends with a fresh hollow pressed against someone's hip. Make that last contact easy to see.",
        "Variation": "Borrow a surface that can register someone's presence. Leave its owner unseen if the place is empty. Broad daylight, a still pose and the chosen shot can make the intrusion feel horribly close."
      }
    },
    {
      "name": "Liminal Dread",
      "instruction": {
        "Intent": "Turn a familiar threshold or waiting place into a trap. The eye follows a believable route out and finds proof it has led straight back here.",
        "Prompt structure": "Identify a unique blemish, possession or trace beside the subject. Show it reappearing at the apparent exit in a physically impossible relationship to the original. Make the way out and the recognizing detail visible together.",
        "Variation": "Scale the loop to the frame, from a depth between two doorways to a fold that opens onto its own outside. Exact continuity of an odd little detail makes the trap harder to dismiss than generic repetition."
      }
    },
    {
      "name": "Haunted Photograph",
      "instruction": {
        "Intent": "Make a dead presence claim a place in an otherwise trustworthy photograph. Give it intention toward the living subject or the object left behind.",
        "Prompt structure": "Find a place in the picture where the paper records a dead person's intention distinctly. Reveal enough of the apparition to recognize what it wants. Give that desire a bodily consequence in the same exposure, such as a dent in a living throat or a lock of hair pulled taut toward a transparent fist. Derive the contact from what the subject is actually doing.",
        "Variation": "Choose a presence that could have belonged here. Its partial visibility and its physical effect should agree down to the point of contact. Keep print age, exposure and wear subordinate to that evidence."
      }
    },
    {
      "name": "Cursed VHS",
      "instruction": {
        "Intent": "Something inside the tape wants out. Catch one readable paused frame in which it has learned to use a recording fault as an opening.",
        "Prompt structure": "Let a familiar feature play correctly in the intact scan lines. Where the tracking slips, show a second exposure in which that feature has gained an appetite or pulled free of its owner. Give the invader one deliberate act that crosses from damaged signal into clean picture.",
        "Variation": "Invent a different breach from the source image, including something on tape holding the real subject in place. Keep analog color bleed or head-switch noise local enough that the viewer can see what has come through."
      }
    },
    {
      "name": "Analog Horror Broadcast",
      "instruction": {
        "Intent": "Turn an official-looking transmission into evidence that the thing giving the public reassurance has already replaced someone. Institutional composure should make the reveal worse.",
        "Prompt structure": "Build a broadcast-specific comparison into the image. Put a station reference portrait or diagram beside a live view of the same subject. The reference looks safe. The live detail reveals what has taken its place. Describe one unmistakable, revolting discrepancy and the official presentation that accepts it as normal.",
        "Variation": "An ordinary object or location can have an approved appearance just as a person can. Invent the substitution from its most recognizable feature. The picture alone should deliver the warning through the intact portion of the raster."
      }
    },
    {
      "name": "Found-Footage Horror",
      "instruction": {
        "Intent": "Make a recovered recording worth being afraid to finish. The person filming was documenting the supplied action and accidentally captured something that explains their sudden fear.",
        "Prompt structure": "Compose one recovered still with two discoveries. Near the ordinary action give the audience a detail the operator missed, with enough exposed anatomy to recognize a threat. Closer to the lens show its bearing on the person recording, such as a barbed tendril already snagged in the camera strap.",
        "Variation": "Use a single artifact that belongs to the recording device at this instant. Preserve the selected crop. For a fixed camera, put the danger at its mount or its blind edge. Everything described must coexist in that one frame."
      }
    },
    {
      "name": "Surveillance Horror",
      "instruction": {
        "Intent": "An impersonal security feed has caught an ambush its subject cannot see. Let the viewer discover where a watcher has been hiding in plain sight.",
        "Prompt structure": "Use the camera's blind area as part of the scare. Identify an ordinary obstruction, then show an unmistakable piece of a watcher extending beyond it toward the exposed person or their route. Put the point of danger and the unwitting subject in one legible spatial relationship.",
        "Variation": "Vary the hiding place and the giveaway anatomy. With a fixed or close shot, use the immediate foreground or a reflective patch to expose what the monitored subject cannot see. Keep any timestamps incidental."
      }
    },
    {
      "name": "Gothic Haunting",
      "instruction": {
        "Intent": "Give grief a possessive, ghostly body. A dead inhabitant, lover or mourner recognizes something in this place and reaches to reclaim it.",
        "Prompt structure": "Find what the dead once loved or owned in the supplied scene. Give the revenant one identifying remnant of burial or decay and a gesture of almost familiar tenderness. Make that tenderness physically possessive where the two meet, as though the burial is taking the living subject with it.",
        "Variation": "Let decay touch something present and precious. Adapt the haunting to a modern room or a sunny street as readily as an old house. Give the dead a particular desire and keep the original action legible."
      }
    },
    {
      "name": "Dark Fairy Tale",
      "instruction": {
        "Intent": "Make a familiar fairy-tale bargain come due at the worst possible moment. Beauty should lure the eye directly into the bite.",
        "Prompt structure": "Find something beautiful or useful that the subject has already accepted. Turn one of its ordinary functions into an enchanted debt with a bodily price. Show a lovely detail drawing the eye to the precise point where the price is being collected.",
        "Variation": "Give the magic a simple visual rule a child could recognize and an adult would dread. Use cruelty, appetite or transformation, and keep the cost visible without adding a written explanation."
      }
    },
    {
      "name": "Folk Horror",
      "instruction": {
        "Intent": "Give an ordinary community custom a dreadful purpose. The person in this scene has been chosen, and someone has already prepared their exact place.",
        "Prompt structure": "Make one site-specific handmade token or arrangement unmistakably resemble this particular subject, down to a private detail of dress or posture. Show what has been done to the token or where the custom places its living counterpart. Let the viewer understand the intended fate at a glance.",
        "Variation": "Use materials locals could gather here, even in a modern city. Repeated handwork implies many willing participants while keeping an empty place empty. The resemblance and the fate matter more than masks or generic ritual decoration."
      }
    },
    {
      "name": "Occult Horror",
      "instruction": {
        "Intent": "Show the moment a malign rite recognizes its intended subject and takes hold. Something that ought to be inert is answering.",
        "Prompt structure": "Make a closed pattern out of surfaces already present. Where the lines meet, have the pattern take something visibly particular to the subject. Show the empty impression on one side and that exact displaced substance or living feature on the other. The completed connection should tell the viewer who has been claimed.",
        "Variation": "Build the supernatural effect out of shape, alignment and bodily response. One completed connection with an awful visible consequence carries more force than a roomful of occult symbols."
      }
    },
    {
      "name": "Psychological Dread",
      "instruction": {
        "Intent": "Let a person going about an ordinary task discover a credible record of their own death, captivity or disappearance. Keep the scene plausible enough that the discovery feels like evidence.",
        "Prompt structure": "Put the ordinary living subject and an unmistakable record of them in the same picture. Show the fate in a specific bodily detail and prove the identity with a second, private detail both versions share. Make it clear that this record was already here before they arrived. A viewer should understand the discovery even if no words are legible.",
        "Variation": "Use the kind of record this place could hold, from an old exposure or newsprint likeness to a cast impression or memorial object. Let the present subject's small, involuntary gesture show recognition. Keep the fear centered on what they now know about themselves."
      }
    },
    {
      "name": "Sleep-Paralysis Nightmare",
      "instruction": {
        "Intent": "Give helpless awareness a visible shape. The subject can see something horribly intimate approaching and cannot make their body answer.",
        "Prompt structure": "Hold the subject in the requested position. Give their attempt to move one physical tell, like a small ridge of fabric raised by a straining fingertip. In their sightline show a specific visitor leaning close to examine them. Name a recognizably wrong part of its face and exactly what it is doing against their skin.",
        "Variation": "Carry the paralysis into this location and posture. Give the visitor an intimate behavior that would be unbearable while immobilized: counting the subject's eyelashes one by one, breathing just inside a nostril or easing one eyelid wider. Invent who or what can do this here."
      }
    },
    {
      "name": "Surreal Fever Nightmare",
      "instruction": {
        "Intent": "Give the scene the merciless logic of a high fever. Let one familiar shape reproduce inside another until it becomes clear the subject is caught in the change.",
        "Prompt structure": "Choose a material rhyme from the brief and carry it through two linked, increasingly horrible transformations visible in the same still. Paper creases might continue as folds of gum, each gripping a tiny folded version of the hand that holds it. Make both links tangible.",
        "Variation": "Invent a new chain from each subject's shapes, colors or textures. Keep the original action recognizable inside the impossibility. Concentrate the nightmare in one contiguous transformation the eye can follow."
      }
    },
    {
      "name": "Claustrophobic Terror",
      "instruction": {
        "Intent": "Make the remaining breathing room visibly run out. Let the viewer feel exactly where the subject would snag if they tried to move.",
        "Prompt structure": "Bring two boundaries of the existing scene into crushing proximity. Show a physical sign of compression on the trapped subject or an object they hold, then show that the last apparent opening is narrower still. Keep the pressure, the trapped surface and the failed escape visible.",
        "Variation": "The vise can be a whole room or the tiny clearance around a hand in an open landscape. Preserve the requested shot size. Name the local materials touching, bowing or catching under pressure."
      }
    },
    {
      "name": "Cosmic Horror",
      "instruction": {
        "Intent": "Reveal that the familiar scene is a minute part of an immense living intelligence. Something on a scale the subject cannot grasp has turned its attention here.",
        "Prompt structure": "Use an ordinary feature as a scale reference, connect it to a vast anatomical form, then show the physical response to being noticed. Widely separated circles might resolve as pores around one contracting pupil, their edges pulling recognizable structures toward its center. Invent the revelation from the location.",
        "Variation": "Keep the person or object recognizable at its original scale. In a tight view let a familiar reflection or a vanishing succession of tiny features disclose the enormity. Give the impossible scale a crisp, countable clue."
      }
    },
    {
      "name": "Abyssal Horror",
      "instruction": {
        "Intent": "Open an appalling depth in a place that ought to have a bottom. Show that something adapted to crushing darkness has followed the subject up to the lip.",
        "Prompt structure": "Give the viewer a near rim, repeated size cues dropping away into depth, and a distinct sign of life rising past them. One pale, blind feeding organ can already be folded over the top edge while the rest dwindles far below. Make the proximity of that contact clear.",
        "Variation": "Preserve dry land, daylight and the supplied setting. A seam, drain, fold or pupil can contain the drop. Choose anatomy shaped by depth, pressure or feeding in total darkness and give the rim a physical reaction to its arrival."
      }
    },
    {
      "name": "Creature Feature Horror",
      "instruction": {
        "Intent": "Put a frightening, physically convincing creature on screen. Catch it doing something that reveals how it hunts or feeds. Give any creature already in the brief the starring moment.",
        "Prompt structure": "Invent one distinctive adaptation at work against a familiar surface or object. Use the site to determine how the animal gets purchase, senses its quarry or opens to feed. Describe moving anatomy in enough detail to build the creature as a practical effect. Give the viewer evidence of size, weight and proximity.",
        "Variation": "Invent anatomy that belongs to this habitat. If the brief fixes the cast, reveal only the occupied surface, emerging mouthpart or existing creature needed to honor it. Keep the original pose, direction of travel and chosen crop."
      }
    },
    {
      "name": "Body Horror",
      "instruction": {
        "Intent": "Make a recognizable body betray its owner's intention in plain view. Keep the requested action going even as a specific body part starts an independent, hideously purposeful action of its own.",
        "Prompt structure": "Start at the joint, muscle or opening that makes this particular gesture possible. Give it a second, incompatible purpose that the body is already carrying out. Describe the mechanics through visible skin tension, misplaced articulation or newly exposed anatomy. Make the subject's continued ordinary action the most disturbing part.",
        "Variation": "Invent a bodily betrayal specific to the action. Wax, rubber and sculpture can suffer it in their own material. Honor an explicit intact or uninjured subject through closed-skin displacement, and retain the original pose and identifying details."
      }
    },
    {
      "name": "Visceral Gore Horror",
      "instruction": {
        "Intent": "Stage one unforgettable gore-effects reveal in full view. Give the horror weight, wetness and a recognizable internal structure doing something horribly wrong.",
        "Prompt structure": "Build the set piece at a contact already in the scene. Show the torn outer layer, an identifiable internal structure exposed underneath, and a disgustingly physical action that structure continues to perform in the wrong place. Follow the weight and direction of the spill onto a recognizable surface.",
        "Variation": "Choose one legible anatomical impossibility. Use gravity, pooling or strands under tension to sell its weight. Match wax, latex or living tissue to the actual subject. Where someone must stay unharmed, give the organic eruption to a nearby surface or prop."
      }
    },
    {
      "name": "Demonic Horror",
      "instruction": {
        "Intent": "Give an intelligent, malicious presence a way to exercise control over the subject. Make its violation of the subject's will obvious in the picture.",
        "Prompt structure": "Describe the requested gesture and a contrary gesture the possessing force makes through its host, garment or shadow. Let one specific infernal feature expose who is in control. Show precisely how it takes command of a part of the subject that should answer only to its owner.",
        "Variation": "Invent a form of possession that exploits this particular action. Preserve explicit expressions, cast and pose by placing the usurping gesture in a distinct feature. Convey calculated cruelty through intimate control."
      }
    },
    {
      "name": "Extreme Nightmare Fuel",
      "instruction": {
        "Intent": "Go straight for the image someone wishes they could unsee. Bring a grotesque, intentional impossibility into intimate contact with something the subject trusts.",
        "Prompt structure": "Lead with the worst discovery. Fuse two familiar features from the brief into one abomination with a clear appetite or purpose. Then show a precise, almost private detail which proves that what it has been feeding on belongs to the subject. Make both discoveries visible at once.",
        "Variation": "Escalate one coherent image to a sickening conclusion. Keep scale, points of contact and surface detail clear enough to draw. Invent the abomination for each brief and let it dominate even a bright, ordinary setting."
      }
    },
    {
      "name": "Jumpscare - Sudden Reveal",
      "instruction": {
        "Intent": "Stage a visual ambush through recognition. Something the viewer just accepted as harmless is already a predator at exactly that distance.",
        "Prompt structure": "Show the familiar outline and the feature that suddenly breaks its disguise in the same still. Work backward from a horrible recognition to the harmless shape that concealed it. Make the opened eye, unfolded limb or newly legible jaw big enough to change how the viewer sees the entire picture.",
        "Variation": "Use shape or alignment actually available in this scene. Teeth, limbs, a watching face or an impossible grip can complete the reveal. Preserve the requested shot and lighting. The shock comes from recognizing what was there all along."
      }
    },
    {
      "name": "Jumpscare - Flashlit Shock",
      "instruction": {
        "Intent": "Freeze the instant a flash exposes something hideous at touching distance. Make the viewer see far more of it than they wanted to.",
        "Prompt structure": "State what the flash caught in the first sentence. Give the threat a recognizable body part and a dreadful action caught halfway through, such as a mouth unfolding, talons parting around an ankle or a head turning backward to bite. Show where that anatomy touches something familiar. Choose the anatomy to fit the subject and setting.",
        "Variation": "Let distance determine the size of the anatomy. In a wide shot the flash could reveal enormous hooked fingers curled over a roofline, each the size of a door. In a tight shot one wet tooth catching on a thread may fill the frame. Keep the requested daylight or darkness and give the flash its own short shadow."
      }
    },
    {
      "name": "Jumpscare - Found-Footage Lunge",
      "instruction": {
        "Intent": "Catch the last readable video frame of something rushing at the recording lens. The threat is already crossing the distance to the viewer.",
        "Prompt structure": "Show one hideously legible leading feature at the near plane and its trailing body or point of origin still beside the supplied subject. Let a claw smearing the lens, a mouth eclipsing the glass, or skin folding at impact locate the collision. Keep enough of the scene to measure the distance it crossed.",
        "Variation": "Give the attacker a shape that could erupt from this setting. Scale the incursion to the selected shot, keeping the original action visible behind it. Use a single directional smear or rolling-shutter bend and a sharply readable point of impact."
      }
    },
    {
      "name": "Grimdark Fantasy",
      "instruction": {
        "Intent": "Make the visible world feel costly to inhabit. Let the weight of use or compromise appear in appropriate materials while the requested subject keeps its dignity and identity.",
        "Prompt structure": "Name the subject and its task. Find a surface, silhouette or lighting relationship that suggests sustained hardship and describe its consequence for how the subject reads. Prefer a specific material detail to a declaration of despair.",
        "Variation": "A pristine object amid harsher values can carry the mood as well as a worn one. Preserve any specified condition, colors and setting. Avoid supplying a war or disaster as backstory."
      }
    },
    {
      "name": "Dark Fantasy",
      "instruction": {
        "Intent": "Give an existing form a beauty that also feels dangerous. Let the qualities that attract attention carry a second, less reassuring implication.",
        "Prompt structure": "Describe the subject and choose a graceful feature of its material, outline or illumination. Follow that feature into a sharper, deeper or more uncertain part of the same scene.",
        "Variation": "Choose the character of the magic from the source shapes. Rich luminous color and spare shadow can both work. Keep named places, costumes and participants recognizable."
      }
    },
    {
      "name": "Sword and Sorcery",
      "instruction": {
        "Intent": "Give the subject the bold physical presence of a painted adventure cover. Make the materials substantial and the action immediately legible, even in a quiet moment.",
        "Prompt structure": "Paint the brief as the cover of a pulp adventure. Give the existing gesture a strong thrust and an opposing force that can be seen in the cloth, terrain or material under strain. Put the richest brushwork at that contact. Let warm and cool masses carve out the silhouette. Use a scene-specific source of peril or effort when the brief leaves room.",
        "Variation": "Use the energy of the supplied action. Stillness can feel poised for adventure without beginning a fight. Add weapons, costumes or spell effects only when already implied."
      }
    },
    {
      "name": "Epic High Fantasy",
      "instruction": {
        "Intent": "Make the existing subject belong to a larger, coherent world. Grandeur can come from layered space or from the workmanship visible in a small object.",
        "Prompt structure": "Set the small human-scale action against evidence of a civilization with a past. Invent a distinctive feature of the supplied place or object, then show how the same design continues at a second scale. Lead the eye from the immediate gesture outward as far as the selected framing permits. Make the world's scale readable in the picture itself.",
        "Variation": "Set the degree of scale by the selected framing. Intimate craftsmanship can imply history without a sweeping vista. Keep named places and people specific to the brief."
      }
    },
    {
      "name": "Heroic Fantasy",
      "instruction": {
        "Intent": "Give the subject a clear, purposeful presence. Let the arrangement of weight and light suggest resolve in the action already underway.",
        "Prompt structure": "Find what is worth doing in the user's action and show the effort that it takes. Compose the figure so the gesture reads clearly against an opposing weight, flow or patch of light. If the moment is quiet, make the purpose legible in exactly what the figure steadies, shelters or holds in place.",
        "Variation": "Resolve may read as quiet steadiness or energetic effort. Draw that distinction from the brief. Courage can be visible without a quest, an adversary or a victory scene."
      }
    },
    {
      "name": "Mythic Legend",
      "instruction": {
        "Intent": "Let the moment read as an image a culture might remember across generations. Give existing gestures and shapes the clarity of an emblem while preserving their particulars.",
        "Prompt structure": "Name the subject and the relationship at the heart of the scene. Echo that relationship in the weight, repetition or scale of forms already present. Keep the action concrete enough to read without a narrated legend.",
        "Variation": "Choose solemn simplicity or intricate ornament according to the source. Keep culturally specified details accurate and reserve sacred imagery, named deities and written inscriptions for explicit requests."
      }
    },
    {
      "name": "Medieval Fantasy",
      "instruction": {
        "Intent": "Suggest a preindustrial fantasy world through visible workmanship. Look for ways a surface could be joined, patterned or finished by hand within the brief's material constraints.",
        "Prompt structure": "Introduce the requested subject, then describe one relevant construction detail and how the light makes it readable. Let the surroundings echo the degree of care, wealth or utility suggested by that detail.",
        "Variation": "A plain household object and a ceremonial one call for different treatment. Preserve modern features when central to the request. Avoid forcing castles, heraldry or a fixed historical costume into every scene."
      }
    },
    {
      "name": "Arcane Sorcery",
      "instruction": {
        "Intent": "Give magic the appearance of an underlying rule. Choose a visible relationship among light, geometry and the existing subject that could recur consistently.",
        "Prompt structure": "Ground the subject first. Show where an arcane pattern seems to originate, then follow one consequence across a nearby edge or surface. The viewer should be able to trace the effect without an explanation of spell lore.",
        "Variation": "Magic may be exact, fluid or barely perceptible. Derive its geometry and color from the scene. Keep casters, inscriptions and new spellcasting actions dependent on the brief."
      }
    },
    {
      "name": "Elemental Magic",
      "instruction": {
        "Intent": "Make an elemental influence recognizable through the behavior of matter and light. Choose an element suited to the requested scene or use the supplied one.",
        "Prompt structure": "Make the chosen element do one visibly extraordinary thing while keeping its material character. Establish a source in the scene, give the force a distinctive path and show its effect at the point it reaches. Ordinary heat shimmer, wetness, windblown cloth or dust alone would describe the weather or activity just as well.",
        "Variation": "A restrained change in texture can carry as much identity as a large display. Set intensity from the brief and retain the original materials, weather and action where specified."
      }
    },
    {
      "name": "Celestial Magic",
      "instruction": {
        "Intent": "Imply a relationship between the subject and the rhythms of the sky. A sense of orbit, radiance or immense measured distance can carry the magic at any scale.",
        "Prompt structure": "Choose a recognizable celestial behavior such as an eclipse, orbit, phase or transit. Make it happen at the scale of the scene through an existing object, light or shadow. Show the alignment and its visible consequence. Moon-colored lighting alone gives the viewer too little to recognize the magic.",
        "Variation": "Choose a solar, lunar or more abstract interpretation that fits the palette and light. Keep interiors and daylight scenes intact. A literal sky, constellation or eclipse needs support."
      }
    },
    {
      "name": "Witchcraft Fantasy",
      "instruction": {
        "Intent": "Make magic feel intimate and practiced, as though knowledge is present in how familiar materials have been handled. Preserve the actual setting and activity.",
        "Prompt structure": "Invent one small, practiced enchantment using what the subject already handles. A mundane material should answer a touch or arrangement in a visibly impossible yet precise way. Show the mark of repeated use and the result of the charm together. Keep the person's role and stated action intact.",
        "Variation": "The effect may be domestic, austere or wild, depending on the brief. Let existing objects supply its visual vocabulary. Keep practitioners, familiars and ritual tools conditional on the scene."
      }
    },
    {
      "name": "Alchemical Fantasy",
      "instruction": {
        "Intent": "Give the appearance of matter caught between two states. Use the distinct behavior of the supplied substances to make the transformation feel studied and deliberate.",
        "Prompt structure": "Choose a transformation that goes beyond the material's ordinary heating, cooling or wear. Show the advancing boundary between two visibly distinct states of the same substance. Give the boundary a telltale deposit, crystal habit or changed reflection that a careful observer could notice. Preserve the supplied object's identity, shape and any specified color.",
        "Variation": "Choose slow, subtle change or a more luminous reaction according to the prompt. Apparatus, manuscripts and diagrams belong only where the setting supports them."
      }
    },
    {
      "name": "Dragon Fantasy",
      "instruction": {
        "Intent": "Convey legendary weight, age or power through the shapes and surfaces already in the scene. Use an actual dragon when the brief supplies one.",
        "Prompt structure": "Establish the subject at the requested scale. If a dragon is present, let a particular contour or weight-bearing contact convey its presence. Otherwise echo that visual power in an existing material or sweeping form.",
        "Variation": "The treatment can be serene, regal or formidable. Let the source suggest the palette and element. Fire, wings, treasure and a new creature each need support in the request."
      }
    },
    {
      "name": "Enchanted Forest",
      "instruction": {
        "Intent": "Give the scene the layered visual logic of living growth. Let an existing pattern branch, shelter another form or filter the available light.",
        "Prompt structure": "Give the growth already in the scene one impossible but consistent habit. Show how two parts of the living pattern respond to the subject or to each other at this instant. Let the viewer discover the enchantment in a leaf, root, opening or shadow. Ordinary greenery and dappled light can establish the woodland around it.",
        "Variation": "Choose the density and seasonality the brief allows. A sparse pattern or a single shifting reflection can suggest enchantment while preserving a non-forest setting."
      }
    },
    {
      "name": "Faerie Realm",
      "instruction": {
        "Intent": "Make familiar forms feel unusually delicate or strangely scaled. A well-chosen relationship between a fine detail and the whole subject gives the world its otherworldly precision.",
        "Prompt structure": "Set up a small but consequential reversal of scale in an existing detail. Something familiar should look made for an exquisitely different scale of life. Give the viewer two nearby features by which to judge it. Let this delicate, slightly alien logic carry the enchantment even in a close shot.",
        "Variation": "Choose an inviting or unnerving elegance from the source mood. Light may glint, diffuse or remain matte. Keep wings, flowers and extra beings dependent on the request."
      }
    },
    {
      "name": "Radiant Light Fantasy",
      "instruction": {
        "Intent": "Let benevolent light give the subject an open, renewing presence. Preserve differences between materials even across a luminous range of values.",
        "Prompt structure": "Give luminous energy a gentle, visible effect on one part of the subject or surroundings. Let a second, more distant surface answer that light in a way that suggests renewal. Describe where the color comes from and how different materials receive it. Preserve the time of day and whatever darkness gives the light its shape.",
        "Variation": "Radiance can be warm, cool, broad or finely concentrated. Draw it from conditions the scene permits. An indoor or night setting can keep its identity without being converted to daylight."
      }
    },
    {
      "name": "Ethereal Fantasy",
      "instruction": {
        "Intent": "Give the subject an impression of lightness through selective transparency, edge loss or separation between layers. Keep a stable shape the viewer can recognize.",
        "Prompt structure": "Name the focal form and a feature that holds together clearly. Let an adjoining boundary become less certain as light or color passes between existing layers.",
        "Variation": "Choose the effect that suits the material. Opaque objects may gain lightness through surrounding values while remaining solid. Keep the setting and physical action coherent."
      }
    },
    {
      "name": "Whimsical Fantasy",
      "instruction": {
        "Intent": "Look for a playful visual coincidence in what the user supplied. Give the scene a light touch through shape, rhythm or scale while keeping its subject recognizable.",
        "Prompt structure": "Invent one playful visual joke using the supplied subject and surroundings. Give a familiar detail an unexpected second job, or let two unrelated shapes appear to recognize or help each other. Show the setup and payoff together so someone could point to exactly what is funny or charming. Keep the requested action.",
        "Variation": "Whimsy can be quiet and dry or buoyant and colorful. Let the original mood set the degree. A playful reading need not turn an object into a character or start a new event."
      }
    },
    {
      "name": "Cozy Fantasy",
      "instruction": {
        "Intent": "Make the scene feel accommodating at the scale of its subject. Warmth can come from material, spacing or the way light settles around a familiar activity.",
        "Prompt structure": "Give the existing scene a small, useful enchantment that makes someone's ordinary task easier or a place more welcoming. Show whom it helps and the physical sign of it at work. Let warmth follow that act of care through the existing materials, even outdoors or in cool light.",
        "Variation": "An outdoor or cool-toned setting can feel welcoming through softness and proximity. Draw comforts from what the scene contains and leave conventional domestic props optional."
      }
    },
    {
      "name": "Storybook Fantasy",
      "instruction": {
        "Intent": "Make the requested instant legible as a self-contained illustration. Give the subject a readable silhouette and let secondary details quietly support the same story.",
        "Prompt structure": "Establish who or what matters and what is happening. Use a recurring shape, brush rhythm or color passage to connect the focal detail to its surroundings. Describe the illustrated surface where it contributes.",
        "Variation": "The page can feel spare, richly ornamental or softly painted. Follow the intended mood and composition. Add borders, printed text and extra story events only when requested."
      }
    },
    {
      "name": "Science Fantasy",
      "instruction": {
        "Intent": "Give technology and magic one shared visual rule. The same contour, material or light behavior should make an existing object feel both engineered and enchanted.",
        "Prompt structure": "Identify the subject and something that visibly serves a purpose. Show how an unexpected optical or material property follows that functional shape, then let its effect register nearby.",
        "Variation": "Choose whether the first impression is technological or mythic. Let the second emerge on closer inspection. Preserve recognizable functions and the requested historical or natural setting."
      }
    },
    {
      "name": "Steampunk Adventure",
      "instruction": {
        "Intent": "Suggest a world of mechanical ingenuity through how the existing subject appears assembled or finished. Give the design enough physical logic to feel usable.",
        "Prompt structure": "Describe the subject and a visible join, load-bearing curve or moving interface where the design could plausibly show workmanship. Link the lighting or patina to that particular surface.",
        "Variation": "A refined precision instrument and a heavy working object deserve different finishes. Use compatible materials and reserve exposed machinery, steam and period accessories for scenes that warrant them."
      }
    },
    {
      "name": "Clockpunk Fantasy",
      "instruction": {
        "Intent": "Suggest finely timed mechanical craft. Think about how a visible rhythm of small parts or divisions could imply measured movement inside the supplied form.",
        "Prompt structure": "Begin with the recognizable subject, then follow an existing curve, joint or repeating interval into a finer scale of detail. Explain the implied motion through the alignment of the shapes.",
        "Variation": "Choose delicate, austere or ornate workmanship according to the object's role. In nonmechanical scenes let repetition suggest clockwork. Add literal gears only where the form could use them."
      }
    },
    {
      "name": "Dieselpunk Sci-Fi",
      "instruction": {
        "Intent": "Give the scene the weight and manufacturing character of an industrial age imagining its future. Surface treatment should reflect the working purpose and scale of each form.",
        "Prompt structure": "Set down the subject, then emphasize a load-bearing section, repeated stamped shape or heavy tonal division that suits it. Show how use or light distinguishes one surface from the next.",
        "Variation": "An immaculate manufactured finish and an exhausted working surface tell different stories. Follow the source's condition and keep military imagery, engines and vehicles conditional."
      }
    },
    {
      "name": "Atompunk Retrofuture",
      "instruction": {
        "Intent": "Give existing forms the graphic optimism of an atomic-age vision of tomorrow. Look for an expansive curve or a clear geometric rhythm already latent in the design.",
        "Prompt structure": "Introduce the subject, describe how its functional outline takes on a streamlined character, then support that impression with a material or color relationship appropriate to the scene.",
        "Variation": "Choose a restrained or exuberant atomic-age finish for the designed objects. Keep materials attached to the right things. A chrome machine can stand beside an ordinary cloth jacket. Preserve the subject's own clothing, action and specified colors."
      }
    },
    {
      "name": "Retro Science Fiction",
      "instruction": {
        "Intent": "Make the scene read like a speculative cover illustration from an earlier vision of the future. Use bold separation of masses and an imaginative treatment of familiar forms.",
        "Prompt structure": "State the subject and what the viewer should notice about it. Describe a painted transition, silhouette or lighting contrast that gives the moment a sense of discovery. Keep the requested framing readable.",
        "Variation": "Take the speculative cue from the existing environment. Wonder can arise in a domestic detail or a vast landscape. Keep planets, machinery, titles and new adventures dependent on the request."
      }
    },
    {
      "name": "Cassette Futurism",
      "instruction": {
        "Intent": "Imagine advanced functions expressed through tangible analog design. Edges, seams and physical control surfaces can suggest how an existing device might feel to use.",
        "Prompt structure": "Describe the subject and its function, then locate the tactile design in a visible component or surrounding material that supports it. Indicate the size and wear of that feature relative to the whole.",
        "Variation": "Choose durable utilitarian design or carefully maintained precision as the scene suggests. In scenes without devices use modular shape and color relationships. Keep invented interfaces and lettering out."
      }
    },
    {
      "name": "Hard Science Fiction",
      "instruction": {
        "Intent": "Make the visual choices answer to a plausible physical constraint. Clear relationships among materials, scale and function give the scene its speculative credibility.",
        "Prompt structure": "Establish the subject's purpose or environment. Choose a constraint such as heat, visibility or load that the brief supports and describe its visible consequence for an existing form. Keep any inference modest.",
        "Variation": "Different settings call for different engineering solutions. Preserve known details and express mechanisms through what can be seen. Skip technical specifications that do no visual work."
      }
    },
    {
      "name": "Space Opera",
      "instruction": {
        "Intent": "Give the requested instant the breadth and drama of a much larger story. Use differences of scale, value or finish to make the focal subject feel consequential.",
        "Prompt structure": "Give the supplied action a place in a grand spacefaring civilization. Choose one extraordinary but setting-compatible detail of scale or design through which that civilization becomes visible. Connect the human-scale gesture to that detail in the chosen crop. Let ceremonial color or strong silhouettes lend drama where the brief permits.",
        "Variation": "A modest interior can hold a reflected sweep of planetary light or a piece of infrastructure repeated on a breathtaking scale. Invent a fresh cue that belongs to this place. Preserve named locations and people. A new ship, battle or character needs a reason in the brief."
      }
    },
    {
      "name": "Alien World",
      "instruction": {
        "Intent": "Make the environment unfamiliar in a way that feels internally consistent. Establish a visual rule for an existing material, pattern of growth or response to the light.",
        "Prompt structure": "Introduce the requested subject as the point of reference. Show how that rule affects one nearby feature, then repeat its consequence farther away if the view permits. Retain the identity of the subject itself.",
        "Variation": "Choose an unfamiliar relationship specific to this environment. A small shift in atmospheric color may suffice. Keep named ecosystems, bodies and essential geographic features coherent."
      }
    },
    {
      "name": "Cyberpunk Neon",
      "instruction": {
        "Intent": "Make artificial color feel embedded in the life of the place. Connect concentrated light and layered surfaces to the requested subject so the palette has a physical source.",
        "Prompt structure": "Start with the subject in its existing surroundings. Trace a light band into a reflection, silhouette or colored shadow that reveals something about that subject. Let a quieter value anchor the more saturated areas.",
        "Variation": "Choose hues from the brief and a density suited to the shot. Daylight, dry surfaces and sparse settings are viable. Keep new signage, cybernetics and city architecture conditional."
      }
    },
    {
      "name": "Tech-Noir Future",
      "instruction": {
        "Intent": "Give the future a restrained, isolating atmosphere. Let a precise artificial surface or light boundary divide areas that otherwise feel subdued.",
        "Prompt structure": "Name the subject and action, then place the strongest transition where it reveals an important contour or leaves part of the setting uncertain. Use reflected detail only where the material supports it.",
        "Variation": "The image may be almost monochrome or carry one distinct color family. Work with the existing place and time. A mood of distance can emerge without a crime or surveillance event."
      }
    },
    {
      "name": "Solarpunk Utopia",
      "instruction": {
        "Intent": "Convey a future in which inhabiting and maintaining a place feels compatible with living systems. Give the optimism a visible basis in the supplied scene.",
        "Prompt structure": "Introduce the subject and look for a relationship between function and environment. Describe how a material uses light, how a structure admits air, or a similarly grounded relationship already possible here.",
        "Variation": "Work at the scale of the actual subject. Repair, careful resource use or a welcoming layout can express the idea indoors or without vegetation. New infrastructure belongs only where supported."
      }
    },
    {
      "name": "Biopunk Future",
      "instruction": {
        "Intent": "Make an existing material or engineered form look as though it grew into its function. Preserve the anatomy, identity and condition of living subjects.",
        "Prompt structure": "Identify the subject, then locate a gradual transition in its surface, branching pattern or translucency. Describe how the texture follows the shape or function so the biological impression is coherent.",
        "Variation": "Choose a cultivated, clinical or unruly character according to the brief. The treatment can be subtle in a realistic setting. Preserve intact surfaces and leave injury or mutation to explicit requests."
      }
    },
    {
      "name": "Biomechanical Sci-Fi",
      "instruction": {
        "Intent": "Make organic and mechanical forms meet through a believable shared function. A transition that carries tension, bends or bears weight makes the fusion legible.",
        "Prompt structure": "Ground the subject in its existing action. Follow an actual joint, support or contour from a more organic texture into a manufactured one, describing how their surfaces meet.",
        "Variation": "Set the balance of living and engineered character from the brief. Polished, dry and fibrous treatments can all work. Preserve specified anatomy and keep any additional organism out of the design."
      }
    },
    {
      "name": "Post-Apocalyptic Sci-Fi",
      "instruction": {
        "Intent": "Give the image a sense of life or material continuing after disruption. Let the present condition of objects suggest a larger history without naming an invented catastrophe.",
        "Prompt structure": "Name the subject and its current use. Choose a compatible repair, wear pattern or contrast between older design and present conditions. Let that detail give the eye evidence of continuity.",
        "Variation": "The scene might be orderly, improvised or newly reclaimed. Respect explicitly pristine objects and intact settings. Quiet changes in light or presentation can carry the mood there."
      }
    },
    {
      "name": "Megastructure Sci-Fi",
      "instruction": {
        "Intent": "Make engineered scale comprehensible through relationships between levels of detail. The viewer needs a familiar unit against which to judge a larger repeating form.",
        "Prompt structure": "Introduce the subject at the requested shot size. Link a visible feature to the next structural scale through alignment, repetition or diminishing contrast. Stop where the frame no longer supplies reliable detail.",
        "Variation": "A close view can imply a vast continuation beyond its edges. A wide one can show it directly. Choose scale cues already supported by the scene and keep the focal subject readable."
      }
    },
    {
      "name": "Holographic Future",
      "instruction": {
        "Intent": "Let an existing form appear defined partly by projected light. Think about what can be seen through it and where its brightness would register on adjacent surfaces.",
        "Prompt structure": "Keep each object in the position, support and contact relationships given in the brief. Choose a real surface behind the projection that remains visible through it, and a nearby surface that catches its light. Use the difference between the two to establish the projected form.",
        "Variation": "Choose the density, color and stability of the projection to fit the scene. The subject can remain solid with a partly holographic finish. Avoid default interface panels and invented labels."
      }
    },
    {
      "name": "Vibrant Color Pop",
      "instruction": {
        "Intent": "Build energy through a relationship between colors. Choose the surface that deserves emphasis and let nearby values make its saturation evident.",
        "Prompt structure": "Name the focal subject and its supplied colors. Identify a neighboring area whose hue, value or relative neutrality makes the focal color stand out. Keep the strongest contrast attached to the important detail.",
        "Variation": "Choose a concentrated accent or several balanced color masses according to the scene. Preserve specified hues. A small bright patch can carry the effect in an otherwise quiet image."
      }
    },
    {
      "name": "Vintage Poster",
      "instruction": {
        "Intent": "Translate the scene into a printed design readable at a glance. Simplify the subject into distinct masses that could be carried by a small number of inks.",
        "Prompt structure": "Lead with the subject's most recognizable outline. Group its secondary features into larger tone or color shapes. If the surface matters, locate paper tooth or imperfect ink at a particular edge.",
        "Variation": "The print may be fresh, weathered, spare or ornamental. Let the request determine the period feel and retain exact requested lettering. Add slogans, borders and logos only if asked."
      }
    },
    {
      "name": "Concept Art",
      "instruction": {
        "Intent": "Treat the result as visual development for the subject, including when the source calls it a photograph. Make a design decision visible through silhouette, proportion or material grouping.",
        "Prompt structure": "State the design problem implicit in the brief, translating it into the visible form of the subject. Describe its broad shape first and resolve only the detail that explains how the design works.",
        "Variation": "A quick painted study and a restrained tonal exploration can both communicate the idea. Keep the original subject and setting in one coherent view unless alternatives were requested."
      }
    },
    {
      "name": "Painterly Illustration",
      "instruction": {
        "Intent": "Let the handling of paint direct attention through the scene. Choose where a form is described closely and where a broader mark can stand for several details.",
        "Prompt structure": "Introduce the subject and its principal light or color mass. Describe how marks follow the form at the focal point and loosen across a neighboring area. Retain distinctive features and requested text.",
        "Variation": "Decide the degree of abstraction, mark size and palette from the scene's character. Brushwork can feel quiet and precise as well as expansive. Keep technique subordinate to what the image depicts."
      }
    },
    {
      "name": "Silhouette",
      "instruction": {
        "Intent": "Make the subject identifiable by its outer shape and by the openings between forms. Establish enough value separation for that shape to register immediately.",
        "Prompt structure": "Name the subject and action, then describe the contour or negative space that distinguishes them. Give the surrounding field a compatible value and preserve details that can actually read at the outline.",
        "Variation": "Preserve explicit colors with distinct flat shapes when they matter. A scarf can read by its outer knot and the strip of color reaching beyond a shoulder. Choose the simplest value separation and contour that preserve this particular subject. Keep internal modeling spare."
      }
    },
    {
      "name": "Line Drawing",
      "instruction": {
        "Intent": "Let contours carry identity, volume and overlap with a minimum of tonal fill. A line should explain a change of plane or boundary in the subject.",
        "Prompt structure": "Establish the largest outline, then select a few interior lines that describe the defining form or action. Describe a change of weight, a break or an overlap where it clarifies depth.",
        "Variation": "Choose spare uniform strokes or a more varied hand according to the subject. Preserve significant surface markings and leave dense shading to scenes that explicitly require it."
      }
    },
    {
      "name": "Pencil Drawing",
      "instruction": {
        "Intent": "Build the subject in graphite through pressure and direction of stroke. Let the character of a mark reflect the surface or plane it describes.",
        "Prompt structure": "Describe the subject's main contour and the tonal shift that turns it into volume. Locate a change in stroke density or paper showing through where it explains a particular feature.",
        "Variation": "Choose a light searching sketch or a more resolved tonal study as appropriate. Hard precision and soft shading can coexist at different scales. Retain requested color information if explicitly essential."
      }
    },
    {
      "name": "Charcoal Drawing",
      "instruction": {
        "Intent": "Think in masses of dark charcoal, exposed ground and light lifted out of a dark passage. Keep the subject recognizable when small details merge.",
        "Prompt structure": "Begin with the silhouette and the relation between the two largest values. Pick a boundary that needs a compressed dark, a soft drag or a lifted highlight and locate that mark on the subject.",
        "Variation": "Choose broad gestural handling or a quieter rubbed tone to fit the moment. Let the paper participate where it helps the image breathe. Keep the darkest mark purposeful."
      }
    },
    {
      "name": "Ink Drawing",
      "instruction": {
        "Intent": "Give the subject a decisive drawn structure in ink. Irreversible-looking strokes, open paper and the direction of hatching can describe very different materials.",
        "Prompt structure": "Introduce the subject and a contour that establishes its weight. Describe one interior passage where line spacing, a solid dark or a broken edge explains volume or texture.",
        "Variation": "Choose an economical pen line, a broad brush passage or a mix suited to the subject. The paper can stay mostly open. Mark density should follow the focal hierarchy."
      }
    },
    {
      "name": "Crayon Drawing",
      "instruction": {
        "Intent": "Make the illustration feel built from wax dragged over a surface. Shapes and marks should retain the pressure and direction of the hand that made them.",
        "Prompt structure": "Name the subject and block its defining forms in color. Pick a passage where the ground catches through a lighter stroke or where layered pressure brings a feature into focus.",
        "Variation": "Choose loose, exuberant marks or deliberate dense coverage to suit the scene. Preserve the original tone and apparent age of the subject. The medium itself supplies the handmade quality."
      }
    },
    {
      "name": "Colored Pencil",
      "instruction": {
        "Intent": "Describe the image as layers of fine colored strokes. Let the direction of the marks follow a surface, and let overlapping colors build depth gradually.",
        "Prompt structure": "Establish the subject's local color, then identify a particular shadow, transition or highlight where the layering stays visible. Keep defining edges as precise as the subject needs.",
        "Variation": "A lightly hatched study and a heavily burnished finish solve different material problems. Choose the handling from the texture of the requested subject and preserve specified colors."
      }
    },
    {
      "name": "Watercolor",
      "instruction": {
        "Intent": "Build the subject with transparent color on a light ground. Let the meeting of water and pigment explain at least one visible edge in the image.",
        "Prompt structure": "Name the focal form and decide where it needs a clean boundary to stay recognizable. Describe an adjacent wash that softens, pools or shows the paper beneath it, according to the surface depicted.",
        "Variation": "Choose the wetness and pigment strength for this scene. A sharply reserved highlight can carry a busy subject, while a broad quiet wash can carry a simple one. Draw the palette from the source."
      }
    },
    {
      "name": "Oil Painting",
      "instruction": {
        "Intent": "Describe forms as masses of paint whose thickness and transparency can differ across the surface. Keep light and shadow coherent before attending to individual brushmarks.",
        "Prompt structure": "Write the finished image as a visual description. Locate a ridge of loaded paint on a light-facing plane and a thin glaze where a darker passage needs depth, or choose quieter handling when the subject calls for it. Describe the visible paint surface and its subject directly, leaving workshop directions out of the prompt.",
        "Variation": "Smooth blending, broken color and raised paint are different choices. Use the handling that serves the scale and mood of the subject. The scene can be contemporary or historical."
      }
    },
    {
      "name": "Acrylic Painting",
      "instruction": {
        "Intent": "Build the scene from paint layers that can cover, interrupt or sharpen each other. Let the opacity and edge control give the result its painted character.",
        "Prompt structure": "Begin with broad planes of color that establish the subject. Choose a visible edge where one layer cuts across another or a textured mark reveals the underpainting. Preserve identifying detail at the focal point.",
        "Variation": "Crisp flat fields and looser dragged marks are both plausible. Use local surface and light to choose between them. The medium places no requirement on palette or era."
      }
    },
    {
      "name": "Pastel Drawing",
      "instruction": {
        "Intent": "Let dry pigment sit visibly on the ground. Soft blended passages and a few intact marks can separate atmosphere from the subject's defining edges.",
        "Prompt structure": "Introduce the subject through its major color or value masses. Describe a particular transition that benefits from blending and an edge where an unblended stroke restores clarity.",
        "Variation": "Choose powdery softness or firmer directional marks according to the material. Pastels can hold deep saturated color as well as pale tones. Follow the brief's palette and scale."
      }
    },
    {
      "name": "Marker Illustration",
      "instruction": {
        "Intent": "Treat color as controlled passes of ink whose overlap changes value. Let stroke direction and clean separations make the subject readable.",
        "Prompt structure": "Name the subject and group it into a few color planes. Describe where a second pass deepens a shadow or where untouched ground supplies a highlight. Keep that choice tied to the visible form.",
        "Variation": "Choose broad graphic fills or fine directional marks from the scene. A polished product study and an informal sketch can share this medium without sharing a palette."
      }
    },
    {
      "name": "Comic Book",
      "instruction": {
        "Intent": "Make the scene readable as a single illustrated beat. Contour, spot blacks and value groups should make the action or relationship immediately understandable.",
        "Prompt structure": "State the subject and what happens in the instant shown. Describe the strongest silhouette and how an inked shadow or color block separates it from supporting detail.",
        "Variation": "Choose spare or intricate inks to fit the mood. Quiet moments deserve as much graphic clarity as action. Include panels, captions, sound effects or speech balloons only when requested."
      }
    },
    {
      "name": "Manga Ink",
      "instruction": {
        "Intent": "Use the visual economy of black-and-white manga. Balance solid ink, open paper and finer marks so the viewer can follow the scene without dialogue.",
        "Prompt structure": "Draw the beat as a black-and-white manga panel. Use a confident contour for the gesture and assign the important planes distinct solid-black, white or screentone values. If the brief names colors, retain their owners in the wording and translate those colors into different printed values. Place the cleanest gap or line break where it helps the reader follow the action.",
        "Variation": "A still scene can rely on generous open space, while a dense one may need layered tones. Match the energy of the source and keep panels, lettering and speed effects conditional."
      }
    },
    {
      "name": "Woodcut Print",
      "instruction": {
        "Intent": "Translate the image into areas that would take ink and cuts that would expose the ground. Think about the shape of the remaining dark mass as much as the carved line.",
        "Prompt structure": "Name the subject and simplify its silhouette. Choose a visible plane whose direction can be explained by changing the width, spacing or curve of a set of cuts.",
        "Variation": "Choose fine engraving-like detail or broad forceful cuts according to scale. A restrained second ink can be useful when color matters. Keep the original scene recognizable at print scale."
      }
    },
    {
      "name": "Paper Cutout",
      "instruction": {
        "Intent": "Construct the image from overlapping pieces whose edges and spacing establish depth. Give each piece a shape that contributes to the subject rather than small arbitrary fragments.",
        "Prompt structure": "Identify the main silhouette and describe which existing form overlaps the next. Locate a cut edge, fold or narrow cast shadow where the viewer can see how the layers sit together.",
        "Variation": "Choose smooth precision or hand-cut irregularity as the scene allows. Depth can be nearly flat or gently raised. Use the requested palette to distinguish adjoining pieces."
      }
    },
    {
      "name": "Pixel Art",
      "instruction": {
        "Intent": "Reduce the subject to deliberately placed pixel clusters. Its outline and strongest internal contrast should read before any fine detail does.",
        "Prompt structure": "Name the subject and essential gesture. Identify the boundary or feature that must survive simplification, then describe how stepped shapes or small grouped highlights separate it from the surrounding colors.",
        "Variation": "Choose a palette and relative pixel scale suited to the scene. Preserve meaningful lettering or identifiers if requested. Leave game interfaces, sprite sheets and borders to explicit instructions."
      }
    },
    {
      "name": "Claymation",
      "instruction": {
        "Intent": "Present a still from a world of hand-shaped, physically lit models. Material handling should reveal how the existing form is built and how it occupies space.",
        "Prompt structure": "Describe the subject and its balance or point of contact. Follow the light across a modeled curve and into a join or fine surface mark where the handmade scale becomes evident.",
        "Variation": "Choose a smoothly finished model or more openly worked clay according to its character. Preserve the requested action and expression. Stop-motion texture can read in a completely still pose."
      }
    },
    {
      "name": "3D Render",
      "instruction": {
        "Intent": "Describe the subject as a deliberately modeled form with a coherent material response to light. Ground it through scale, contact and relationships to surrounding surfaces.",
        "Prompt structure": "Identify the image as a 3D render and give the modeled subject a readable silhouette. Put geometry and shading to distinct uses. An edge radius can carry a highlight while a change in surface roughness breaks it. Show one such decision on a specific feature and establish weight with a contact shadow or reflection appropriate to the existing surface.",
        "Variation": "The render may be stylized or physically realistic depending on the brief. Choose detail level accordingly. Avoid renderer names, sampling jargon and extra showcase equipment."
      }
    },
    {
      "name": "Booru Tags",
      "instruction": {
        "Intent": "Express the image in compact booru-style tags, comma separated. Use recognizable visual concepts and keep specific identities, counts and literal text faithful to the source.",
        "Prompt structure": "Write one comma-separated tag line. Tag each fact once. Combine the exact subject count and identity in the clearest form the target model accepts, keeping explicit ages and identities unambiguous. Choose the most specific useful tag for an attribute, action or setting before moving to the next fact. Preserve quoted text as one unit.",
        "Variation": "Small scenes can use fewer tags. Prefer a relationship that distinguishes the image to a list of body parts, synonyms or metadata. Related tags earn separate places only when each adds information."
      }
    },
    {
      "name": "Realistic Natural Light",
      "instruction": {
        "Intent": "Make the scene feel photographed in light that could actually reach the subject from its surroundings. Preserve the time, weather and setting established in the request.",
        "Prompt structure": "Begin with the subject in its environment. Locate a plausible direction or spread of light, then describe its effect on a specific plane, material or cast shadow. Let that consequence establish realism.",
        "Variation": "Open shade, direct light and diffuse sky create different edge behavior. Choose the condition that fits the given scene and keep color and exposure grounded in what it would reveal."
      }
    },
    {
      "name": "No Quality Tags",
      "instruction": {
        "Intent": "Describe the image through its content and requested visual qualities. Keep the vocabulary observational and omit generic rankings, prestige labels, resolution hype and praise.",
        "Prompt structure": "Identify the subject and action, then keep the attributes that tell the generator what to depict. If an adjective simply rates how impressive the result should be, omit it or replace it with a supported visible property.",
        "Variation": "Retain the requested medium, composition, literal wording and any genuinely descriptive technical detail. Match the user's preferred density and format. The preset does not require the scene itself to be plain."
      }
    },
    {
      "name": "Anime",
      "instruction": {
        "Intent": "Translate the subject into a readable anime drawing while retaining its defining features. Let shape design, line emphasis and grouped values carry the likeness or material identity.",
        "Prompt structure": "Describe the subject and action, then pick the contour or plane that conveys the most character. Show how a simplified shadow or color relationship supports it within the existing setting.",
        "Variation": "Adjust the balance of delicacy, exaggeration and detail to the source. People, objects and landscapes can all use this treatment. Reserve genre motifs and production-era effects for requests that call for them."
      }
    },
    {
      "name": "Retro 90s Anime",
      "instruction": {
        "Intent": "Give the image the character of a hand-drawn cel photographed against painted art. Keep the original subject and its era intact within that visual treatment.",
        "Prompt structure": "Name the subject and describe the inked boundary or discrete cel shadow that makes it readable. Where surroundings are visible, let their painted texture register differently from the foreground drawing.",
        "Variation": "Choose economical television-style handling or a more detailed production cel as the scene suggests. Analog softness can be very slight. Preserve requested color and let the scene dictate its own mood."
      }
    },
    {
      "name": "Shonen Action Anime",
      "instruction": {
        "Intent": "Give the requested instant force through clear silhouettes and directional linework. Let effort read from the action's actual mechanics, including the tension before movement.",
        "Prompt structure": "State the action and what bears its weight. Follow its direction through an outline, foreshortened form or sharply divided shadow, preserving the visible relationship between the subject and its surroundings.",
        "Variation": "A still pose can carry energy through balance and graphic contrast. Scale the accents to the existing action. Do not invent battles, powers, opponents or a different camera angle."
      }
    },
    {
      "name": "Shojo Romance Anime",
      "instruction": {
        "Intent": "Give the drawing emotional clarity through sensitive line weight and thoughtful spacing. Let the original relationship or mood determine the degree of tenderness.",
        "Prompt structure": "Name the subject and the detail through which feeling is visible. Follow a fine contour, held gesture or changing highlight into a quieter supporting area. Keep established expressions and relationships intact.",
        "Variation": "The drawing can be poised, melancholy or playful. Let the palette and ornament grow from the scene. Flowers, sparkles, romantic partners and new expressions are optional only where supported."
      }
    },
    {
      "name": "Slice-of-Life Anime",
      "instruction": {
        "Intent": "Draw the everyday moment with enough specificity to feel lived in. Small ordinary relationships between a subject, its task and its surroundings carry the interest.",
        "Prompt structure": "Identify the activity and a particular detail that shows its current stage. Describe how a clean contour, simple cel shadow or carefully observed background feature makes that detail readable.",
        "Variation": "Use the actual place, time and tempo of the request. A crowded interior and a quiet open space deserve different visual rhythms. Keep ordinary activity significant without adding a subplot."
      }
    },
    {
      "name": "Dark Fantasy Anime",
      "instruction": {
        "Intent": "Give an anime drawing a sense of ancient or unsettling possibility through its existing shapes. Retain the clarity of inked silhouettes even in difficult light.",
        "Prompt structure": "Draw an immediately recognizable anime silhouette. Invent one ominous, fable-like relationship between two existing forms, such as a cast shadow that gives an ordinary gesture a second meaning. Show what the viewer would actually see in the linework, cel shadow or pattern. Keep the person's identity, action and specified colors intact.",
        "Variation": "Choose austere shadows or intricate ink detail according to the scene and framing. Preserve supplied colors and the existing cast. Creatures, wounds and supernatural incidents need support in the request."
      }
    },
    {
      "name": "Chibi Anime",
      "instruction": {
        "Intent": "Translate the design into compact chibi proportions while keeping it immediately recognizable. Simplify around the features that distinguish this subject from another.",
        "Prompt structure": "Name the subject and its identifying shapes or colors. For figures, relate the enlarged head and small body to a readable gesture. For objects or companions, echo that economy of rounded, simplified forms.",
        "Variation": "Choose how far proportions can compress before the requested pose, expression or accessory loses meaning. Keep the original age, mood and action apparent within the stylization."
      }
    },
    {
      "name": "Modern Anime Cel Shading",
      "instruction": {
        "Intent": "Give the subject a polished digital anime finish through controlled boundaries between light and shadow. Keep line, value and color working together at the selected scale.",
        "Prompt structure": "Introduce the subject and choose a plane whose cel shadow explains its shape. Relate a crisp focal edge to the softer color or atmospheric separation available elsewhere in the scene.",
        "Variation": "Choose a quiet graphic finish or richer compositing according to the light and materials. Concentrate fine detail where it clarifies the subject. Preserve the requested viewpoint and character design."
      }
    },
    {
      "name": "Analog Monochrome CCTV",
      "instruction": {
        "Intent": "Translate the scene into luminance as an older monochrome security recording would. Let the limited signal change what the viewer can distinguish without changing the chosen viewpoint.",
        "Prompt structure": "Render the chosen shot as a single-channel analog signal. Keep named colored items identifiable by their different gray values, textures or contours and preserve exact visible lettering. Tie one analog defect to a real edge or motion in the scene. The selected framing sets camera height, distance and crop.",
        "Variation": "Choose the defect according to the scene's motion and contrast. Quiet footage can retain substantial clarity. Keep implied overlays, captions and time stamps out unless requested."
      }
    },
    {
      "name": "Infrared Night-Vision CCTV",
      "instruction": {
        "Intent": "Show how an infrared security sensor would register the scene. Surface reflectance and distance from the illuminator govern the apparent brightness, including on materials that look dark in daylight.",
        "Prompt structure": "Render the subject from the selected position with an infrared illuminator close to the lens. Place the strongest return on a plausible near or retroreflective surface and show where it falls into grain at distance. Keep the requested field of view and figure placement. Camera height and shot size come from Framing.",
        "Variation": "Choose near-monochrome toning and grain appropriate to visibility. Eyeshine requires a suitable subject and angle. Outdoor darkness, overlays and visible camera hardware need support in the brief."
      }
    }
  ]
}
