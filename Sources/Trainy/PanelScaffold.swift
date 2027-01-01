import SwiftUI
import TrainyCore

/// Where the tabs' panels sit, chosen once by `RootView` from the window's
/// width and size class and handed down through the environment, so the
/// panels, the map and the floating bars all agree.
struct PanelLayout: Equatable, Sendable {
    /// Width of the side column, or nil when the panel is a bottom sheet.
    let sideWidth: CGFloat?

    var isSide: Bool { sideWidth != nil }

    static let bottomSheet = PanelLayout(sideWidth: nil)
    /// Gap between the side column and the leading edge of the screen.
    static let sideEdge: CGFloat = 12
    /// Gap between the side column and the top and bottom of the screen.
    static let sideFoot: CGFloat = 8
    static let sideCornerRadius: CGFloat = 28

    static func choose(width: CGFloat, sizeClass: UserInterfaceSizeClass?) -> PanelLayout {
        let side = PanelGeometry.sideWidth(windowWidth: Double(width), regularWidth: sizeClass == .regular)
        return PanelLayout(sideWidth: side.map { CGFloat($0) })
    }
}

extension EnvironmentValues {
    @Entry var panelLayout: PanelLayout = .bottomSheet
}

extension View {
    /// Places a bar that floats at the bottom of the screen (the tab bar, a
    /// train's actions). With a bottom sheet it stays where the bar puts
    /// itself, centred. With a side column it sits inside the foot of the
    /// column, so the column reads as one card with its bar.
    @ViewBuilder func panelFooter(_ layout: PanelLayout) -> some View {
        if let width = layout.sideWidth {
            self
                .frame(width: width)
                .padding(.leading, PanelLayout.sideEdge)
                // The column ends `sideFoot` above the bottom edge; the bar
                // sits a little inside it, clear of the home indicator.
                .padding(.bottom, PanelLayout.sideFoot + 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .ignoresSafeArea(edges: .bottom)
        } else {
            self
        }
    }
}

/// A glass panel over the shared map (the map itself is drawn by `RootView`,
/// so it stays put when the tab changes).
///
/// On a normal iPhone the panel sits at the bottom and has two heights.
/// It behaves like a map app's sheet:
/// - at half height the content does not scroll; dragging up anywhere on the
///   panel raises the sheet first,
/// - once the sheet is fully up the content scrolls,
/// - pulling down while the content is at its top lowers the sheet again.
///
/// On a wide screen (iPad, the open iPhone foldable, an iPhone on its side)
/// the panel becomes a floating column on the leading side, the map takes the
/// rest of the screen and the tab bar sits at the foot of the column.
struct PanelScaffold<Header: View, Panel: View>: View {
    let collapsed: CGFloat
    let startExpanded: Bool
    /// Slides the panel out of view (the map stays) while another panel is shown on top.
    let panelHidden: Bool
    /// Stays at the top of the panel while the content scrolls under it.
    let header: () -> Header
    let panel: () -> Panel

    @Environment(\.panelLayout) private var layout

    init(
        collapsed: CGFloat = 0.52,
        startExpanded: Bool = false,
        panelHidden: Bool = false,
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder panel: @escaping () -> Panel
    ) {
        self.collapsed = collapsed
        self.startExpanded = startExpanded
        self.panelHidden = panelHidden
        self.header = header
        self.panel = panel
    }

    var body: some View {
        GeometryReader { geo in
            if let width = layout.sideWidth {
                sideColumn(width: width)
            } else {
                // The drag state lives inside BottomSheet, so moving the sheet
                // redraws only the sheet.
                BottomSheet(
                    small: geo.size.height * collapsed,
                    large: geo.size.height - 8,
                    startExpanded: startExpanded,
                    hidden: panelHidden,
                    header: header,
                    content: panel
                )
                .frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
        .ignoresSafeArea(edges: .bottom)
    }

    private func sideColumn(width: CGFloat) -> some View {
        VStack(spacing: 0) {
            header()
                .padding(.horizontal, 16)
                .padding(.top, 16)
            ScrollView {
                panel()
                    .padding(.horizontal, 16)
                    .padding(.top, 12)
                    // Room for the tab bar (or a train's actions) at the foot
                    // of the column, so the last row can scroll clear of it.
                    .padding(.bottom, 110)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.immediately)
        }
        .frame(width: width)
        .frame(maxHeight: .infinity)
        .clipShape(RoundedRectangle(cornerRadius: PanelLayout.sideCornerRadius, style: .continuous))
        .glassEffect(.regular.tint(Color.panelTint), in: .rect(cornerRadius: PanelLayout.sideCornerRadius))
        .padding(.leading, PanelLayout.sideEdge)
        .padding(.vertical, PanelLayout.sideFoot)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .opacity(panelHidden ? 0 : 1)
        .allowsHitTesting(!panelHidden)
        .accessibilityHidden(panelHidden)
    }
}

extension PanelScaffold where Header == EmptyView {
    init(
        collapsed: CGFloat = 0.52,
        startExpanded: Bool = false,
        panelHidden: Bool = false,
        @ViewBuilder panel: @escaping () -> Panel
    ) {
        self.init(collapsed: collapsed, startExpanded: startExpanded, panelHidden: panelHidden, header: { EmptyView() }, panel: panel)
    }
}

/// How much of the shared map is covered by the panel, so routes are framed
/// in the part that stays visible. `size` is measured with the bottom safe
/// area ignored, as the panel is.
enum MapInsets {
    static func of(_ size: CGSize, layout: PanelLayout) -> (bottom: CGFloat, leading: CGFloat) {
        if let width = layout.sideWidth { return (0, width + PanelLayout.sideEdge) }
        return (size.height * 0.52, 0)
    }
}

/// The draggable two-height sheet used on a normal iPhone.
private struct BottomSheet<Header: View, Content: View>: View {
    let small: CGFloat
    let large: CGFloat
    let hidden: Bool
    let header: () -> Header
    let content: () -> Content

    @State private var expanded: Bool
    /// How far the finger has moved the sheet. Positive is downwards.
    @State private var dragOffset: CGFloat = 0
    /// Finger position at the moment the content reached its top, so pulling
    /// the sheet down starts from there and does not jump.
    @State private var pullAnchor: CGFloat?
    @State private var atTop = true
    /// How far the list is pulled past its top (zero or negative).
    @State private var overscroll: CGFloat = 0
    @State private var position = ScrollPosition(edge: .top)
    @GestureState private var touching = false
    /// The keyboard is put away once per drag, not on every finger move.
    @State private var keyboardDismissed = false

    init(small: CGFloat, large: CGFloat, startExpanded: Bool, hidden: Bool, header: @escaping () -> Header, content: @escaping () -> Content) {
        self.small = small
        self.large = large
        self.hidden = hidden
        self.header = header
        self.content = content
        _expanded = State(initialValue: startExpanded)
    }

    var body: some View {
        let base = expanded ? large : small
        let current = min(max(base - dragOffset, small * 0.85), large)
        VStack(spacing: 0) {
            grabber
            if Header.self != EmptyView.self {
                header()
                    .padding(.horizontal, 16)
                    .padding(.bottom, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    // The pinned header moves the sheet like the grabber does.
                    // Simultaneous, so a chip row in the header still scrolls
                    // sideways; the drag itself ignores sideways swipes.
                    .simultaneousGesture(grabberDrag)
                    .overlay(alignment: .bottom) {
                        Divider().opacity(atTop ? 0 : 1)
                    }
            }
            ScrollView {
                content()
                    .padding(.horizontal, 16)
                    .padding(.bottom, 120)
                    // Cancel the scroll view's own top bounce: when the list
                    // is pulled down from its top the sheet moves, the
                    // content stays still inside it.
                    .offset(y: overscroll)
                    // While the finger moves the sheet the rows let go of the
                    // touch, so lifting the sheet never ends as a tap on the
                    // row under the finger.
                    .allowsHitTesting(dragOffset == 0)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.immediately)
            .scrollPosition($position)
            .scrollDisabled(!expanded)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top <= 0.5
            } action: { _, isAtTop in
                atTop = isAtTop
            }
            .onScrollGeometryChange(for: CGFloat.self) { geometry in
                min(0, geometry.contentOffset.y + geometry.contentInsets.top)
            } action: { _, value in
                overscroll = value
            }
            // Simultaneous at both heights, so a sideways swipe stays with the
            // row under it (swipe to remove, chip rows); the drag itself
            // ignores swipes that start sideways. At half height it moves the
            // sheet; at full height the list scrolls and the drag only
            // watches for a pull-down from the top.
            .simultaneousGesture(contentDrag)
        }
        .frame(height: current)
        .frame(maxWidth: .infinity)
        // Glass does not clip what is inside it; without this, rows would
        // show past the rounded corners while scrolling.
        .clipShape(RoundedRectangle(cornerRadius: 40, style: .continuous))
        .glassEffect(.regular.tint(Color.panelTint), in: .rect(cornerRadius: 40))
        .padding(.horizontal, 6)
        .padding(.bottom, 6)
        .offset(y: hidden ? current + 60 : 0)
        .allowsHitTesting(!hidden)
        .accessibilityHidden(hidden)
        .onChange(of: touching) { _, isTouching in
            // The system can cancel a drag without calling onEnded.
            guard !isTouching else { return }
            pullAnchor = nil
            keyboardDismissed = false
            if dragOffset != 0 {
                withAnimation(.snappy(duration: 0.3)) { dragOffset = 0 }
            }
        }
    }

    // MARK: Gestures

    private static func isSideways(_ value: DragGesture.Value) -> Bool {
        abs(value.translation.width) > abs(value.translation.height) * 1.2
    }

    /// Drag on the panel content.
    private var contentDrag: some Gesture {
        DragGesture(minimumDistance: 8, coordinateSpace: .global)
            .updating($touching) { _, state, _ in state = true }
            .onChanged { value in
                let move = value.translation.height
                // Sideways swipes belong to the chip rows and the coach strip.
                let sideways = Self.isSideways(value)
                // Any up or down drag on the content puts the keyboard away,
                // even when the list is too short to scroll or the drag
                // moves the sheet instead.
                if !keyboardDismissed, !sideways, abs(move) > 10 {
                    keyboardDismissed = true
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
                if !expanded {
                    dragOffset = (sideways && dragOffset == 0) ? 0 : move
                } else if atTop {
                    if pullAnchor == nil {
                        guard !sideways else { return }
                        pullAnchor = move
                    }
                    dragOffset = max(0, move - (pullAnchor ?? move))
                } else {
                    pullAnchor = nil
                    dragOffset = 0
                }
            }
            .onEnded { value in
                let move = value.translation.height
                let predicted = value.predictedEndTranslation.height
                if !expanded {
                    settle(expand: !Self.isSideways(value) && (move < -60 || predicted < -220))
                } else if atTop, let anchor = pullAnchor {
                    let lowered = move - anchor > 80 || predicted - anchor > 260
                    settle(expand: !lowered)
                } else {
                    settle(expand: true)
                }
            }
    }

    /// Drag on the grabber or the pinned header always moves the sheet,
    /// wherever the content is. A swipe that starts sideways is left to the
    /// chip rows and never moves the sheet.
    private var grabberDrag: some Gesture {
        DragGesture(minimumDistance: 4, coordinateSpace: .global)
            .updating($touching) { _, state, _ in state = true }
            .onChanged { value in
                if dragOffset == 0, Self.isSideways(value) { return }
                dragOffset = value.translation.height
            }
            .onEnded { value in
                let move = value.translation.height
                let predicted = value.predictedEndTranslation.height
                if dragOffset == 0, Self.isSideways(value) {
                    settle(expand: expanded)
                } else if expanded {
                    settle(expand: !(move > 60 || predicted > 220))
                } else {
                    settle(expand: move < -60 || predicted < -220)
                }
            }
    }

    private func settle(expand: Bool) {
        withAnimation(.snappy(duration: 0.32)) {
            expanded = expand
            dragOffset = 0
            if !expand { position.scrollTo(edge: .top) }
        }
        pullAnchor = nil
    }

    private var grabber: some View {
        Capsule()
            .fill(Color.white.opacity(0.4))
            .frame(width: 36, height: 5)
            .frame(maxWidth: .infinity)
            .frame(height: 30)
            .contentShape(Rectangle())
            .onTapGesture { settle(expand: !expanded) }
            .gesture(grabberDrag)
            .accessibilityLabel(expanded ? "Collapse panel" : "Expand panel" as LocalizedStringKey)
            .accessibilityAddTraits(.isButton)
    }
}
