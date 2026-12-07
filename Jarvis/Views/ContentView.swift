import SwiftUI

struct ContentView: View {
    var body: some View {
        TabView {
            ShoppingListView()
                .tabItem { Label("Shopping", systemImage: "cart") }
            RecipeListView()
                .tabItem { Label("Recipes", systemImage: "book") }
            MealPlanView()
                .tabItem { Label("Meal Plan", systemImage: "calendar") }
        }
    }
}
