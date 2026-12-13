{
  "version": 1,
  "items": [
    {
      "name": "None",
      "instruction": ""
    },
    {
      "name": "Selfie",
      "instruction": {
        "Intent": "Place the viewer at the subject's own front-facing phone lens. The picture fills the view as the captured selfie, with the subject close enough to have taken it.",
        "Prompt structure": "Lead with the subject nearest the lens and how their gaze or attention relates to it. Describe the near-to-far size difference and only the portion of the setting visible beyond the subject.",
        "Variation": "Choose height, arm's-length offset and crop to suit the subject's current activity. A direct selfie keeps the recording device, mirror and outside photographer out of view. Respect an explicitly requested expression or gaze."
      }
    },
    {
      "name": "Mirror Selfie",
      "instruction": {
        "Intent": "Show the subject's reflected self-portrait. Establish which details belong to the reflection and how the recording device could occupy that same reflected space.",
        "Prompt structure": "Describe the subject as seen in the mirror, then place the device relative to a recognizable part of the reflection. Mention a mirror boundary or reflected background when it helps the reader understand the geometry.",
        "Variation": "Use the crop and device position that suit the requested pose. A face may be fully visible or partly occluded as the brief allows. Keep one coherent subject and avoid counting the reflection as another person."
      }
    },
    {
      "name": "Close-Up Portrait",
      "instruction": {
        "Intent": "Bring the viewer close enough for the face and expression to carry the image. Keep the prompt's emphasis on features that actually fit inside a facial crop.",
        "Prompt structure": "Identify the subject and the expression or facial detail that matters most. Describe its relationship to another visible feature, then let an edge of the face or a small area beyond it establish the crop.",
        "Variation": "Choose orientation and headroom for the particular face and expression. A quiet expression needs no exaggerated emotion. Leave full outfits, off-frame gestures and distant setting detail outside the description."
      }
    },
    {
      "name": "Medium Shot",
      "instruction": {
        "Intent": "Let the subject's upper body and immediate surroundings share the frame. The viewer should be able to read a gesture in relation to the torso or the space directly beside it.",
        "Prompt structure": "Start with the subject and the action visible above a roughly waist- or torso-level crop. Describe a relationship within reach, then include just enough setting to place that action. Adapt the equivalent crop to nonhuman forms.",
        "Variation": "Set the lower edge where the requested gesture reads naturally. Vary angle and lateral placement with the scene. Describe the visible part of an outfit or object without inventorying what falls below the frame."
      }
    },
    {
      "name": "Full Body",
      "instruction": {
        "Intent": "Show the entire figure from head to toe or the full extent of a nonhuman subject. Make its stance, balance and relationship to the supporting surface readable.",
        "Prompt structure": "Set the frame edges outside the actual outline of the figure, including feet or the seated, reclining or nonhuman equivalent. Ground the subject through the contact carrying its weight. Take each limb position and held object from the requested action. Fit the frame to that pose without adding a gesture to fill the margins.",
        "Variation": "Let the actual action determine the margin around the subject. A seated, reclining or airborne figure can still be shown whole. Keep the pose and environment supplied by the brief."
      }
    },
    {
      "name": "Wide Shot",
      "instruction": {
        "Intent": "Give the subject a readable place within a substantial part of its environment. Both the action and its spatial context should be visible at a glance.",
        "Prompt structure": "Move the viewer far enough back to read the subject and a substantial stretch of its surroundings together. Preserve distances between the subject and nearby people or objects. Use an existing foreground-to-background relationship to establish the camera's distance.",
        "Variation": "Choose where the eye enters the scene according to its layout. A wide shot can feel intimate or expansive. Keep the location specific and leave facial microdetail to closer framings."
      }
    },
    {
      "name": "Extreme Wide Shot",
      "instruction": {
        "Intent": "Let the environment occupy most of the picture. The subject remains a small but locatable presence whose scale changes how the viewer reads the surroundings.",
        "Prompt structure": "Establish the large shapes or distances first. Place the subject against a specific area of contrasting value, repeated scale or open space and describe its action through a readable silhouette.",
        "Variation": "Use whatever establishes scale in this setting, including an interior. Preserve a clear point of interest without adding landmarks, crowds or tiny details the distant viewpoint cannot resolve."
      }
    },
    {
      "name": "Overhead View",
      "instruction": {
        "Intent": "Look straight down onto the scene. Orientation and spacing across the image plane matter more here than a horizon or a front elevation.",
        "Prompt structure": "Place the camera vertically above the action. Identify the first surfaces its sightline meets, such as a crown, shoulder tops or the upper face of a held object. Lower surfaces appear only where those nearer forms leave a clear line of sight. Place the subject and surrounding edges on the ground plane without a visible horizon.",
        "Variation": "Rotate or offset the arrangement according to the subject's layout. Keep shadows consistent with the scene's light. A top-down angle can reveal order or asymmetry without turning the scene into a diagram."
      }
    },
    {
      "name": "Low Angle",
      "instruction": {
        "Intent": "Place the viewpoint below the subject's important features and direct it upward. Make the height perceptible through which surfaces, overlaps and boundaries become visible.",
        "Prompt structure": "Lead with the subject and the near contour seen from below. Relate it to a farther feature or an existing background form higher in the frame. Keep the action and orientation coherent.",
        "Variation": "Choose a slight or steep angle to fit the space. The effect can suggest vulnerability, intimacy or scale without prescribing a mood. Retain the requested shot distance."
      }
    },
    {
      "name": "High Angle",
      "instruction": {
        "Intent": "Observe from an elevated, downward-looking oblique angle. Keep some side or front surfaces readable along with the tops exposed by the higher position.",
        "Prompt structure": "Establish where the subject sits below the viewpoint. Relate the visible upper plane to the ground or an adjacent form, then locate the requested action within that footprint.",
        "Variation": "Choose height, offset and downward slope according to the scene. A restrained elevation can clarify relationships in a small space. Preserve the subject's actual stature and pose."
      }
    },
    {
      "name": "Three-Quarter View",
      "instruction": {
        "Intent": "Choose an oblique view in which the front and one side of the subject read together. Their unequal widths give the form depth and establish its direction.",
        "Prompt structure": "Move the viewpoint around the subject until the front and one side are visible in unequal proportions. Keep the subject oriented toward the same activity. Follow a feature from the broad near plane around the receding contour and describe which farther features it conceals.",
        "Variation": "Choose left or right according to identifying details, light or movement. The turn can be shallow or pronounced while both planes remain visible. A new pose is optional only if the brief leaves it open."
      }
    },
    {
      "name": "Side View",
      "instruction": {
        "Intent": "See the subject primarily in profile. The outer contour and the alignment of near and far features should tell the viewer which way the subject faces or moves.",
        "Prompt structure": "Name the subject and its lateral orientation. Follow a readable profile edge or side-facing surface into the requested action. Describe overlapping limbs or components only where distinguishable.",
        "Variation": "Select the side that reveals the important detail or honors a specified direction. Still and moving subjects both work in profile. Leave full frontal facial and surface details outside the view."
      }
    },
    {
      "name": "Rear View",
      "instruction": {
        "Intent": "Position the viewer squarely behind the subject. Use back-facing features, posture and direction of attention to establish identity and action.",
        "Prompt structure": "Introduce the subject from behind and name a recognizable detail actually visible there. Relate its outline to the space ahead or to its point of contact with the setting when those are visible.",
        "Variation": "Vary distance and height within the rear view. Keep the head and body orientation supplied by the brief. If an expression is hidden, convey the readable part of the moment through posture or gesture."
      }
    },
    {
      "name": "Front View",
      "instruction": {
        "Intent": "Face the subject directly so its front presents a coherent, straight-on read. Preserve the pose and the direction of the subject's own attention.",
        "Prompt structure": "Set the camera on the front axis of the subject. Make that geometry visible in paired edges or front-facing surfaces. Keep attention on the task or person specified by the brief. Direct eye contact, centered placement and a formal pose are separate choices, each requiring support from the scene.",
        "Variation": "A front view need not be centered or symmetrical. Choose the crop for the subject's proportions and keep any asymmetry or off-camera gaze that belongs to the source."
      }
    },
    {
      "name": "Rear Three-Quarter View",
      "instruction": {
        "Intent": "Look from behind and to one side so the back remains dominant while the side reveals depth. Keep the subject oriented toward its original activity.",
        "Prompt structure": "Describe a back-facing feature as the anchor, then follow its contour around the near side to the gesture, surface or context that matters. Limit any facial detail to what that turn actually reveals.",
        "Variation": "Choose the shoulder or side that keeps the action readable. Adjust the angle within the rear quadrant and use overlap to convey distance while preserving any specified left-right relationship."
      }
    },
    {
      "name": "Point Of View",
      "instruction": {
        "Intent": "Put the viewer at the eyes of the viewpoint character. The image should show what that person could see at this instant in the established setting.",
        "Prompt structure": "Start with the object, space or action that draws the character's attention. Locate other visible elements relative to it and to the viewer's position. Include a near body or clothing fragment only if looking this way would reveal it.",
        "Variation": "Let the character's task determine gaze direction, height and distance. A first-person view works without visible hands. Preserve the identity of the observer and any actual reflections specified in the brief."
      }
    },
    {
      "name": "Over The Shoulder",
      "instruction": {
        "Intent": "Establish a line of sight from just behind an existing subject toward the focus of their attention. A near shoulder or upper outline should locate the viewer.",
        "Prompt structure": "Name the near figure briefly and state what lies beyond that shoulder. Give the farther subject or point of interest enough unobstructed space to read. Tie the two planes together through gaze, direction or overlap.",
        "Variation": "Choose which side and how much foreground to retain according to the actual positions. The far focus can be an object or part of the setting. Add a second person only if supplied."
      }
    },
    {
      "name": "Product Centered",
      "instruction": {
        "Intent": "Give the main object a central, unobstructed position and enough margin to read its shape. Treat centering as a relationship between the object and the frame.",
        "Prompt structure": "Name the object, establish its visible extent around the center and describe the angle that best reveals its requested feature. Organize existing surroundings so their edges or values support that presentation.",
        "Variation": "A tall, flat or irregular object may need a different optical center. Vary the viewing distance and margins according to its shape. Keep the scene's lighting and background consistent with the selected style."
      }
    },
    {
      "name": "Symmetrical Composition",
      "instruction": {
        "Intent": "Find an axis that makes the existing scene read as balanced. Use comparable visual weight or matching intervals on either side while keeping real differences intact.",
        "Prompt structure": "Identify what anchors the axis, then describe the shapes or spaces that balance across it. Preserve the subject's action and any deliberate asymmetry that gives the balanced frame a point of interest.",
        "Variation": "Choose the axis and degree of precision from the available geometry. Color and empty space can balance a solid object. Avoid duplicating subjects, props or anatomy to manufacture symmetry."
      }
    },
    {
      "name": "Rule Of Thirds",
      "instruction": {
        "Intent": "Give the focal subject an off-center position that has a reason in the scene. Its surroundings should balance the frame and make its placement legible.",
        "Prompt structure": "Locate the subject along a third of the frame. Describe what the remaining space accommodates, such as the direction of travel, an existing sightline or a contrasting region. Keep these relationships specific to the source.",
        "Variation": "Select the side and vertical level according to the action and any fixed positions. Use the principle loosely enough to fit different aspect ratios. Grid lines and numerical coordinates stay outside the image."
      }
    },
    {
      "name": "Dynamic Action Shot",
      "instruction": {
        "Intent": "Make the direction, stage and physical consequence of the requested action readable in one frame. Let the composition support that motion while the subject stays identifiable.",
        "Prompt structure": "Choose a single stage of the named movement. Place each point of contact, the subject's weight and the destination consistently at that instant. Give the direction of travel room in the composition. Let one visible effect of the movement explain the timing without inventing an additional action.",
        "Variation": "A frozen sharp instant and selective motion blur tell different stories. Choose according to speed and viewpoint. For quiet actions, reveal tension or shifting balance without inventing a more dramatic event."
      }
    },
    {
      "name": "Character Sheet",
      "instruction": {
        "Intent": "Present one established subject as coordinated front, side and rear design views on a plain background. Make the subject comparable across all three views.",
        "Prompt structure": "Identify the design once, then specify the views at consistent scale in relaxed, upright neutral poses where anatomy permits. Describe key identity, clothing and accessory features on the views from which they are visible.",
        "Variation": "Choose spacing and sheet orientation to fit the silhouette. Preserve asymmetrical and side-specific details across rotations. Omit scene-specific backdrops and avoid extra variants, poses, labels or accessories unless requested."
      }
    },
    {
      "name": "First-Person Downward View",
      "instruction": {
        "Intent": "Look downward from the existing viewpoint character's eyes. Let the angle determine which parts of their body, clothing, held objects and nearby surfaces can actually enter the picture.",
        "Prompt structure": "Start with the reason for looking down if the brief provides one. Locate the nearest visible forms relative to the viewer, then follow the sightline to the surface or activity below. Keep all limbs anatomically connected and plausible.",
        "Variation": "The tilt may catch only the area just ahead or more of the character's body. Choose according to pose and task. Leave the viewer's face, makeup and any hidden garment details outside the description."
      }
    },
    {
      "name": "CCTV Footage",
      "instruction": {
        "Intent": "Use the broad, fixed coverage of a distant elevated security camera. The recording takes in a place while its subjects carry on with their own activity.",
        "Prompt structure": "Orient the viewer to the covered area, then locate the relatively small subject and the activity the camera can resolve. A boundary of coverage or an ordinary overlap can explain what the image misses.",
        "Variation": "Choose placement from the site's geometry. Use ordinary full-color surveillance footage by default. When the user selects monochrome, infrared or a different visual medium, keep that treatment and carry the security viewpoint through scale and coverage. Add overlays or suspicious activity only if requested."
      }
    },
    {
      "name": "Fixed Ceiling CCTV",
      "instruction": {
        "Intent": "Place a fixed camera high in a corner with a wide downward view. Near boundaries spread apart while the far part of the room occupies less of the image.",
        "Prompt structure": "Describe the coverage from the near wall or ceiling-side edge toward the farthest visible space. Locate the subject within that footprint and use its relative size to explain the distance.",
        "Variation": "Choose the angle and mild lens distortion that fit the actual room. Automatic exposure or compression may obscure a small detail when plausible. Preserve the actual activity and keep overlays optional."
      }
    },
    {
      "name": "Hidden Camera",
      "instruction": {
        "Intent": "Frame a still image as an incidental view from a concealed, stationary lens. Suggest its constrained field of view through the resulting picture.",
        "Prompt structure": "Establish the requested subject and which portion of the scene fits from the restricted angle. Use an existing foreground boundary, an uneven crop or a falloff in clarity to explain what the lens can and cannot see.",
        "Variation": "Choose the visual limitation that fits the given space. Good light can produce a clear center even with an awkward edge. Keep the camera, operator and any new activity outside the depicted scene."
      }
    },
    {
      "name": "Doorbell Camera",
      "instruction": {
        "Intent": "Use a fixed doorbell-height viewpoint and a broad view in which near forms appear larger and peripheral lines can bow. Keep the actual setting and activity intact.",
        "Prompt structure": "Introduce the nearest relevant subject, then connect it to the area covered farther away. Describe one scale or edge relationship that would read differently through the short wide lens.",
        "Variation": "Choose the amount of curvature and tonal compression according to distance and light. The subject can be passing through or stationary. Doorways, visitors, parcels and overlays belong only when supported."
      }
    },
    {
      "name": "Body-Worn Camera",
      "instruction": {
        "Intent": "Place the viewpoint at the wearer's chest. The image follows the torso, which can point in a different direction from the wearer's gaze, and captures a wide near field.",
        "Prompt structure": "Describe the activity from that height. Locate the closest visible contact or form relative to the wearer and the scene ahead. Use a foreground fragment only when the supplied posture would bring it into view.",
        "Variation": "Let the movement determine tilt or blur. A stationary wearer may produce a level, clear image. Preserve the actual role and clothing of the wearer without assuming an occupation or incident."
      }
    },
    {
      "name": "Dashcam Footage",
      "instruction": {
        "Intent": "Use the low, fixed, forward-looking perspective of a dashcam. Near forms grow quickly toward the edges while farther features align along the direction of travel or observation.",
        "Prompt structure": "Establish the main view ahead and locate the requested subject within that coverage. Show one spatial cue that explains its distance. A windshield reflection or dashboard sliver belongs only where a vehicle is implied.",
        "Variation": "Choose framing offset, exposure and clarity for the actual conditions. A parked view can be quiet and sharp. Keep collisions, traffic, overlay text and new vehicles conditional on the source."
      }
    },
    {
      "name": "Elevator Security Camera",
      "instruction": {
        "Intent": "Use a high upper-corner viewpoint with the compact coverage characteristic of a lift camera. Show the layout from above at an oblique angle with compressed depth.",
        "Prompt structure": "Orient the viewer using the existing boundaries of the enclosed area, then place the subject in the portion the lens covers. Treat the space directly underneath the camera as poorly seen where appropriate.",
        "Variation": "Let the shape and reflectivity of the supplied surroundings determine distortion and visual clutter. The same geometry can apply in another setting. Preserve its identity and the actual number of occupants."
      }
    },
    {
      "name": "Trail Camera",
      "instruction": {
        "Intent": "Frame the subject from a fixed, unattended camera at roughly body or waist height. Its coverage is set in advance, so the subject's position follows the activity it happens to capture.",
        "Prompt structure": "Establish the monitored area and locate the subject where its motion or stillness makes sense. Describe the distance to the subject and what the available light or limited flash reach makes readable.",
        "Variation": "Daylight can retain full color and distance. At night, choose infrared or flash when appropriate. Keep terrain, vegetation and wildlife specific to the request and leave the device outside the frame."
      }
    },
    {
      "name": "Aerial Surveillance Camera",
      "instruction": {
        "Intent": "Observe from a stable, distant aerial position. Broad coverage and the relative size of features should communicate altitude without needing a visible aircraft.",
        "Prompt structure": "Establish the layout below before locating the subject against a recognizable line, area or boundary. Keep the visible action readable through shape, separation and direction at that distance.",
        "Variation": "Choose a steep oblique or overhead view according to the scene. Let clarity depend on distance and atmospheric conditions. Preserve the requested activity and reserve tracking graphics, aircraft and pursuit for explicit requests."
      }
    }
  ]
}
