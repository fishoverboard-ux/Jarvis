import Foundation

/// Everyday UK groceries Siri can recognise in one go:
/// "Hey Siri, add milk to Jarvis". Anything else still works with
/// "Hey Siri, add to Jarvis", after which Siri asks what to add.
enum GroceryCatalog {
    static let items: [String] = [
        // Dairy & eggs
        "Milk", "Semi-skimmed milk", "Skimmed milk", "Whole milk", "Oat milk", "Almond milk",
        "Butter", "Eggs", "Cheese", "Cheddar", "Mozzarella", "Parmesan", "Feta", "Halloumi",
        "Cream cheese", "Yoghurt", "Greek yoghurt", "Double cream", "Single cream", "Creme fraiche",
        "Sour cream",
        // Bakery
        "Bread", "Sliced bread", "Wholemeal bread", "Sourdough", "Bagels", "Wraps", "Tortillas",
        "Pitta bread", "Naan bread", "Crumpets", "Croissants", "Bread rolls", "Burger buns", "English muffins",
        // Fruit
        "Apples", "Bananas", "Oranges", "Lemons", "Limes", "Grapes", "Strawberries", "Blueberries",
        "Raspberries", "Pears", "Avocados", "Mango", "Pineapple", "Melon", "Satsumas", "Kiwi",
        // Veg
        "Potatoes", "Sweet potatoes", "Onions", "Red onions", "Spring onions", "Garlic", "Ginger",
        "Carrots", "Broccoli", "Cauliflower", "Peppers", "Red peppers", "Tomatoes", "Cherry tomatoes",
        "Cucumber", "Lettuce", "Salad", "Spinach", "Rocket", "Mushrooms", "Courgettes", "Aubergine",
        "Leeks", "Celery", "Peas", "Green beans", "Sweetcorn", "Cabbage", "Kale", "Butternut squash",
        "Chillies", "Fresh coriander", "Fresh basil", "Fresh parsley", "Beansprouts", "Asparagus",
        // Meat & fish
        "Chicken", "Chicken breasts", "Chicken thighs", "Whole chicken", "Mince", "Beef mince",
        "Turkey mince", "Steak", "Pork chops", "Sausages", "Bacon", "Ham", "Chorizo", "Lamb",
        "Salmon", "Cod", "Prawns", "Tuna", "Smoked salmon", "Fish fingers",
        // Cupboard
        "Pasta", "Spaghetti", "Penne", "Lasagne sheets", "Rice", "Basmati rice", "Risotto rice",
        "Noodles", "Couscous", "Quinoa", "Flour", "Plain flour", "Self-raising flour", "Sugar",
        "Caster sugar", "Brown sugar", "Icing sugar", "Baking powder", "Bicarbonate of soda",
        "Vanilla extract", "Honey", "Jam", "Peanut butter", "Marmite", "Nutella", "Cereal", "Porridge oats",
        "Granola", "Weetabix", "Tinned tomatoes", "Chopped tomatoes", "Passata", "Tomato puree",
        "Baked beans", "Chickpeas", "Kidney beans", "Lentils", "Coconut milk", "Stock cubes",
        "Chicken stock", "Vegetable stock", "Gravy granules", "Olive oil", "Vegetable oil",
        "Sunflower oil", "Balsamic vinegar", "White wine vinegar", "Soy sauce", "Ketchup",
        "Mayonnaise", "Mustard", "Brown sauce", "Sweet chilli sauce", "Pesto", "Curry paste",
        "Salt", "Black pepper", "Paprika", "Cumin", "Chilli flakes", "Mixed herbs", "Oregano",
        "Cinnamon", "Garam masala", "Turmeric", "Crisps", "Biscuits", "Chocolate", "Crackers",
        "Nuts", "Popcorn", "Rice cakes",
        // Frozen
        "Frozen peas", "Frozen chips", "Ice cream", "Frozen berries", "Frozen pizza", "Ice",
        // Drinks
        "Coffee", "Tea bags", "Orange juice", "Apple juice", "Squash", "Sparkling water",
        "Water", "Coke", "Diet Coke", "Beer", "Wine", "Red wine", "White wine", "Prosecco",
        // Household
        "Toilet roll", "Kitchen roll", "Bin bags", "Washing up liquid", "Dishwasher tablets",
        "Laundry detergent", "Fabric softener", "Kitchen spray", "Bleach", "Sponges", "Cling film",
        "Tin foil", "Baking paper", "Freezer bags", "Batteries", "Light bulbs",
        // Personal care
        "Toothpaste", "Toothbrushes", "Shampoo", "Conditioner", "Shower gel", "Soap", "Hand wash",
        "Deodorant", "Razors", "Tissues", "Cotton pads", "Paracetamol", "Ibuprofen", "Plasters",
        "Sun cream",
    ]

    private static let lookup: Set<String> = Set(items.map { $0.lowercased() })

    static func contains(_ name: String) -> Bool {
        lookup.contains(name.lowercased().trimmingCharacters(in: .whitespacesAndNewlines))
    }
}

/// Remembers what you add, so Siri learns your own items too.
enum GroceryHistory {
    private static let key = "groceryHistory"
    private static let maxRemembered = 150

    static var recent: [String] {
        UserDefaults.standard.stringArray(forKey: key) ?? []
    }

    static func remember(_ names: [String]) {
        var list = recent
        for name in names {
            list.removeAll { $0.caseInsensitiveCompare(name) == .orderedSame }
            list.insert(name, at: 0)
        }
        UserDefaults.standard.set(Array(list.prefix(maxRemembered)), forKey: key)
        JarvisShortcuts.updateAppShortcutParameters()
    }

    /// Your own recent items first, then the everyday catalogue.
    static func suggestionNames() -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        // Short names only: long recipe lines make poor voice phrases.
        for name in recent where name.count <= 30 {
            if seen.insert(name.lowercased()).inserted { result.append(name) }
        }
        for name in GroceryCatalog.items {
            if seen.insert(name.lowercased()).inserted { result.append(name) }
        }
        return result
    }
}
