"""The words a bubble diagram is written with: what people write in a bubble, in English, German and French, and the pitchWise room type it means.

Shared by the drawing of training diagrams (bubble_draw.py), the text pictures (server/training/make_bubble_sprites.py) and the reader (bubble_read.py).
The types are the engine's (shared/plans.js ROOM_TYPES) plus the two a diagram has and a plan of one attic does not need as rooms: the hall (the engine always makes one) and the entrance.
"""

TYPES = ["bedroom", "child", "living", "kitchen", "study", "bath", "wc", "storage", "hall", "entrance"]

# DINO's class names: one per room type, then the two kinds of line between bubbles. A solid line or an arrow means a door ('must'), a dotted or dashed line a wish to be near ('near').
CLASSES = ["bedroom", "child room", "living room", "kitchen", "study", "bathroom", "toilet", "storage room", "hallway", "entrance", "link", "dotted link"]
TYPE_OF_CLASS = dict(zip(CLASSES[:10], TYPES))
CLASS_OF_TYPE = dict(zip(TYPES, CLASSES[:10]))
PROMPT = " . ".join(CLASSES) + " ."

# what people write; "\n" where a long name usually goes on two lines
NAMES = {
    "bedroom": ["Bedroom", "Master bedroom", "Master\nbedroom", "Guest room", "Guest\nroom", "Bedroom 2", "Parents", "Sleeping", "Bed room", "Main bedroom",
                "Schlafzimmer", "Schlafen", "Eltern", "Gästezimmer", "Gast", "Chambre", "Chambre\nparents", "Suite\nparentale", "Chambre d'amis"],
    "child": ["Kid's room", "Kid's\nroom", "Kids' room", "Child's room", "Children", "Nursery", "Kids", "Child", "Kinderzimmer", "Kinder", "Kind",
              "Chambre\nenfant", "Enfants"],
    "living": ["Living room", "Living", "Living/Dining\nroom", "Living / dining", "Lounge", "Family room", "Dining", "Dining room", "Living\nroom",
               "Wohnzimmer", "Wohnen", "Wohnen/Essen", "Essen", "Séjour", "Salon", "Salle à manger", "Séjour/\nrepas"],
    "kitchen": ["Kitchen", "Kitchenette", "Open kitchen", "Küche", "Kochen", "Cuisine", "Kitchen/\ndining"],
    "study": ["Study", "Office", "Home office", "Work room", "Leisure room", "Leisure\nroom", "Library", "Hobby room", "Leisure", "Arbeitszimmer", "Büro",
              "Arbeiten", "Hobby", "Bureau", "Atelier", "Loisirs"],
    "bath": ["Bath", "Bathroom", "Shower room", "En-suite", "Shower", "Bath 2", "Bad", "Badezimmer", "Duschbad", "Salle de bain", "Salle\nde bain", "Douche"],
    "wc": ["WC", "Toilet", "Powder room", "Guest WC", "W.C.", "Gäste-WC", "Toilettes"],
    "storage": ["Storage", "Closet", "Walk-in closet", "Laundry", "Utility", "Pantry", "Store", "Abstellraum", "Abstell.", "Hauswirtschaft", "HWR", "Ankleide",
                "Rangement", "Cellier", "Buanderie", "Dressing"],
    "hall": ["Hallway", "Hall", "Corridor", "Landing", "Circulation", "Flur", "Diele", "Gang", "Couloir", "Dégagement"],
    "entrance": ["Entrance", "Entry", "Foyer", "Stairs", "Staircase", "Eingang", "Treppe", "Entrée", "Escalier"],
}

# text that is on a diagram but in no bubble: DINO must learn to leave it alone
OTHER = ["BUBBLE DIAGRAM", "Bubble diagram", "Ground floor", "Upper floor", "Attic", "Dachgeschoss", "Erdgeschoss", "Combles", "PRIVATE", "PUBLIC", "SERVICE",
         "private zone", "day zone", "night zone", "Legend", "direct access", "visual link", "Option B", "Concept", "Zoning", "Scale 1:100", "N", "Fig. 3",
         "800 × 453", "1024 × 768", "Variante 2", "Zonierung", "Nutzung", "Schéma", "draft", "v2"]


def type_of_name(text):
    """The room type of a name a person wrote (any case, any line breaks), or None."""
    key = " ".join(text.lower().split())
    for t, names in NAMES.items():
        if any(key == " ".join(n.lower().split()) for n in names):
            return t
    return None
