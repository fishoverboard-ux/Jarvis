import SwiftUI

struct ContentView: View {
    @ObservedObject private var pending = PendingImport.shared
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            ShoppingListView()
                .tabItem { Label("Shopping", systemImage: "cart") }
                .tag(0)
            RecipeListView()
                .tabItem { Label("Recipes", systemImage: "book") }
                .tag(1)
            MealPlanView()
                .tabItem { Label("Meal Plan", systemImage: "calendar") }
                .tag(2)
        }
        .onChange(of: pending.request?.id) {
            if pending.request != nil { tab = 1 }
        }
        .sheet(item: $pending.request) { request in
            AddRecipeView(startingLink: request.link)
        }
    }
}
