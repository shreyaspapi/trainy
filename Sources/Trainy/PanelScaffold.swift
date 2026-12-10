import SwiftUI

/// A glass panel over the shared map (the map itself is drawn by `RootView`,
/// so it stays put when the tab changes).
///
/// On a normal iPhone the panel sits at the bottom and has two heights.
/// It behaves like the sheet in Flighty:
/// - at half height the content does not scroll; dragging up anywhere on the
///   panel raises the sheet first,
/// - once the sheet is fully up the content scrolls,
/// - pulling down while the content is at its top lowers the sheet again.
///
/// On a wide screen (the unfolded iPhone Fold, or an iPad) the panel becomes
/// a side column and the map takes the rest of the screen.
struct PanelScaffold<Header: View, Panel: View>: View {
    let collapsed: CGFloat
    let startExpanded: Bool
    /// Slides the panel out of view (the map stays) while another panel is shown on top.
    let panelHidden: Bool
    /// Stays at the top of the panel while the content scrolls under it.
    let header: () -> Header
    let panel: () -> Panel

    /// Width of the side column on a wide screen.
    static var sideColumnWidth: CGFloat { 380 }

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

    static func isWide(_ size: CGSize) -> Bool { size.width >= 700 }

    var body: some View {
        GeometryReader { geo in
            if Self.isWide(geo.size) {
                wideLayout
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

    private var wideLayout: some View {
        VStack(spacing: 0) {
            header()
                .padding(.horizontal, 16)
                .padding(.top, 16)
            ScrollView {
                panel()
                    .padding(.horizontal, 16)
                    .padding(.top, 12)
                    .padding(.bottom, 110)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.immediately)
        }
        .frame(width: Self.sideColumnWidth)
        .clipShape(RoundedRectangle(cornerRadius: 34, style: .continuous))
        .glassEffect(.regular.tint(Color.panelTint), in: .rect(cornerRadius: 34))
        .padding(.leading, 12)
        .padding(.vertical, 8)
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
    static func of(_ size: CGSize) -> (bottom: CGFloat, leading: CGFloat) {
        if size.width >= 700 { return (0, 392) }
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
                    .gesture(grabberDrag)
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
            // Half height: the drag owns the touch, so lifting the sheet
            // never counts as a tap on the row under the finger.
            .highPriorityGesture(contentDrag, isEnabled: !expanded)
            // Full height: the list scrolls and the drag only watches for a
            // pull-down from the top.
            .simultaneousGesture(contentDrag, isEnabled: expanded)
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

    /// Drag on the grabber always moves the sheet, wherever the content is.
    private var grabberDrag: some Gesture {
        DragGesture(minimumDistance: 4, coordinateSpace: .global)
            .updating($touching) { _, state, _ in state = true }
            .onChanged { value in
                dragOffset = value.translation.height
            }
            .onEnded { value in
                let move = value.translation.height
                let predicted = value.predictedEndTranslation.height
                if expanded {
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
            .accessibilityLabel(expanded ? "Collapse panel" : "Expand panel")
            .accessibilityAddTraits(.isButton)
    }
}
