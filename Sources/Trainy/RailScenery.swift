import Foundation

/// A miniature railway in metres. X follows the rails, Y is height above
/// them. A shared palette texture lets each layer render as a single mesh.
struct RailScenery {
    typealias Point = SIMD3<Float>
    private(set) var vertices = [Point]()
    private(set) var uv = [SIMD2<Float>]()
    private(set) var indices = [UInt32]()

    enum Paint: Int, CaseIterable {
        case sky, sun, ridge, hill, forest, leaf, pine, river, ripple, bank
        case iron, beam, concrete, rail, shadow, body, roof, stripe, trim, window, light, glass

        var colors: (day: Int, night: Int) {
            switch self {
            case .sky: (0x80C9EF, 0x142041)
            case .sun: (0xFFF9CC, 0xE6F8FF)
            case .ridge: (0xACBFD2, 0x343E61)
            case .hill: (0x638DA0, 0x222F50)
            case .forest: (0x366D69, 0x152940)
            case .leaf: (0x709D59, 0x234056)
            case .pine: (0x215A52, 0x0C1B30)
            case .river: (0x3895AC, 0x1D4463)
            case .ripple: (0x91DBDC, 0x547A99)
            case .bank: (0x96A67C, 0x32435A)
            case .iron: (0x334457, 0x1B2437)
            case .beam: (0x7491A3, 0x38506A)
            case .concrete: (0xB3BBC0, 0x526885)
            case .rail: (0xF1E9D6, 0x8398B6)
            case .shadow: (0x162235, 0x0A1020)
            case .body: (0xF5F5EC, 0x91A8CF)
            case .roof: (0xCBDADE, 0x657DA6)
            case .stripe: (0x1559A1, 0x234888)
            case .trim: (0xFFB321, 0xFFAC39)
            case .window: (0x45728E, 0xFFCA74)
            case .light: (0xFFFCD6, 0xFFF6CA)
            case .glass: (0x172E48, 0x102345)
            }
        }
    }

    // Each palette strip runs from shadow to full sunlight.
    private mutating func face(_ color: Paint, _ a: Point, _ b: Point, _ c: Point, _ d: Point? = nil,
                               shade: Float = 1, top: Float? = nil) {
        let start = UInt32(vertices.count)
        let u = (Float(color.rawValue) + 0.5) / Float(Paint.allCases.count)
        vertices.append(contentsOf: [a, b, c])
        uv.append(contentsOf: [[u, shade], [u, shade], [u, top ?? shade]])
        indices.append(contentsOf: [start, start+1, start+2])
        if let d {
            vertices.append(d)
            uv.append([u, top ?? shade])
            indices.append(contentsOf: [start, start+2, start+3])
        }
    }

    private mutating func box(_ color: Paint, _ center: Point, _ size: Point, slope: Float = 0) {
        let a = center - size / 2, b = center + size / 2
        let p = Point(a.x,a.y,a.z), q = Point(b.x,a.y,a.z), r = Point(b.x,a.y,b.z), s = Point(a.x,a.y,b.z)
        let lift = Point(slope,size.y,0)
        face(color, p, q, q+lift, p+lift, shade: 0.40)
        face(color, q, r, r+lift, q+lift, shade: 0.72)
        face(color, r, s, s+lift, r+lift, shade: 0.82)
        face(color, s, p, p+lift, s+lift, shade: 0.48)
        face(color, p+lift, q+lift, r+lift, s+lift)
        face(color, p, s, r, q, shade: 0.08)
    }

    static func train() -> Self {
        var mesh = Self()
        for index in 0..<7 { mesh.coach(at: -Float(index) * 20, cab: index == 0) }
        return mesh
    }

    private mutating func coach(at x: Float, cab: Bool) {
        for axle: Float in [-6.2, 6.2] {
            box(.shadow, [x+axle,0.53,0], [3.5,0.94,2.34])
            for wheel: Float in [-1.1, 1.1] {
                for side: Float in [-1, 1] {
                    let hub = Point(x+axle+wheel,0.51,side*1.19)
                    for i in 0..<12 {
                        let a = Float(i) * .pi / 6, b = Float(i+1) * .pi / 6
                        face(.iron, hub, hub + [0.5*cos(a),0.5*sin(a),0], hub + [0.5*cos(b),0.5*sin(b),0])
                    }
                    box(.beam, hub, [0.3,0.3,0.08])
                }
            }
        }
        box(.iron, [x,0.85,0], [19.9,0.58,2.68])
        box(.shadow, [x-9.9,2.18,0], [0.7,2.52,2.68])
        let length: Float = cab ? 17 : 19.5
        let mid = x + (length - 19.5) / 2
        box(.body, [mid,2.39,0], [length,2.74,3.12])
        box(.roof, [mid,3.8,0], [length,0.16,2.87])
        box(.stripe, [mid,1.31,0], [length,0.50,3.14])
        box(.trim, [mid,1.63,0], [length,0.10,3.15])
        box(.glass, [mid,2.7,0], [length,1.02,3.14])
        for side: Float in [-1,1] {
            for i in 0..<(cab ? 8 : 10) {
                let at = x - 6.65 + Float(i) * 1.47
                box(.window, [at,2.7,side*1.58], [1.26,0.82,0.035])
                box(.light, [at,3.04,side*1.60], [1.21,0.055,0.02])
            }
            for door in [x-8.45, mid+length/2-1] {
                box(.stripe, [door,2.35,side*1.585], [1.04,2.52,0.05])
                box(.glass, [door,2.7,side*1.62], [0.65,0.90,0.04])
                box(.trim, [door+0.36,2,side*1.62], [0.05,0.34,0.04])
            }
        }
        for vent: Float in [-4.6, 3.0] {
            box(.concrete, [x+vent,3.99,0], [3.9,0.25,1.8])
            for i in -4...4 { box(.beam, [x+vent+Float(i)*0.36,4.13,0], [0.16,0.05,1.4]) }
        }
        if cab {
            // Raked windscreen, deep blue mask and twin headlamps.
            box(.stripe, [x+8.52,1.32,0], [2.6,1.25,3.07], slope: -0.25)
            box(.body, [x+8.36,2.04,0], [2.36,0.50,3.05], slope: -0.25)
            box(.glass, [x+8.1,2.96,0], [2.45,1.42,2.98], slope: -1.42)
            face(.hill, [x+9.16,2.45,-1.46], [x+9.16,2.45,-1.02],
                 [x+8.04,3.57,0.33], [x+8.04,3.57,-0.12], shade: 0.28)
            box(.trim, [x+9.88,1.07,0], [0.08,0.12,2.78], slope: -0.02)
            box(.iron, [x+9.96,0.83,0], [0.25,0.28,0.64])
            box(.light, [x+7.98,3.74,0], [0.06,0.14,0.68])
            box(.stripe, [x+9.35,2.96,0], [0.09,1.42,0.08], slope: -1.42)
            box(.body, [x+7.42,3.75,0], [1.05,0.24,2.91])
            for side: Float in [-1,1] {
                box(.light, [x+9.71,1.65,side*0.94], [0.2,0.22,0.74])
                box(.trim, [x+9.85,1.02,side*0.91], [0.16,0.12,1.14])
            }
        }
    }

    static let period: Float = 96

    static func viaduct() -> Self {
        var m = Self()
        // The camera stays beside the cab. Repeating the surroundings by
        // exactly one section keeps the motion continuous at the seam.
        for section in -5...4 {
            let x = Float(section) * period
            m.box(.concrete, [x,-1,0], [96,1.2,6.6])
            m.box(.iron, [x,-0.42,0], [96,0.14,3.8])
            m.box(.hill, [x,-25.91,3], [96,0.06,7])
            for i in -48..<48 { m.box(.beam, [x+Float(i),-0.25,0], [0.26,0.2,2.9]) }
            for side: Float in [-1,1] {
                m.box(.rail, [x,-0.08,side*0.84], [96,0.16,0.10])
                m.box(.beam, [x,-2,side*2.2], [96,1.35,0.72])
                m.box(.iron, [x,-5.8,side*2.2], [96,0.46,0.48])
                for bay in -8..<8 {
                    let lean: Float = bay.isMultiple(of: 2) ? 6 : -6
                    m.box(.beam, [x+Float(bay)*6+3-lean/2,-4,side*2.2], [0.52,3.64,0.36], slope: lean)
                }
                m.box(.rail, [x,0.54,side*3.15], [96,0.1,0.1])
                m.box(.trim, [x,-0.43,side*3.26], [96,0.12,0.1])
                for post in -12..<12 {
                    m.box(.beam, [x+Float(post)*4,0,side*3.15], [0.09,1.1,0.09])
                }
            }
            for dx: Float in [-24,24] {
                m.box(.concrete, [x+dx,-17,0], [3,29,4.4])
                m.box(.beam, [x+dx,-3,0], [7,1.5,5.6])
                for side: Float in [-1,1] {
                    m.box(.concrete, [x+dx,-8,0], [1.45,9,3.8], slope: side*11)
                }
                m.box(.iron, [x+dx,3.2,-2.72], [0.18,7.4,0.18])
                m.box(.beam, [x+dx,6.4,-1.1], [0.12,0.12,3.42])
                m.box(.iron, [x+dx,6.31,0], [0.1,0.24,0.1])
                m.box(.light, [x+dx,0.6,3.15], [0.32,0.24,0.16])
            }
            m.box(.iron, [x,6.21,0], [96,0.046,0.046])
            for tree in 0..<44 {
                let at = Float(tree)*2.18-48
                let z: Float = (tree % 2 == 0 ? -1 : 1) * (42 + Float(tree*7 % 13))
                let height = Float(10 + tree*13 % 14)
                m.tree(x+at, z, height)
                let ripple = z * (0.16 + Float(tree*11 % 16)*0.03)
                m.box(.ripple, [x+at,-25.95,ripple], [Float(2+tree%6),0.02,0.22])
            }
        }
        return m
    }

    private mutating func tree(_ x: Float, _ z: Float, _ h: Float) {
        let base = Point(x,-24,z)
        for i in 0..<3 {
            let p = base + Point(0,Float(i)*h*0.2,0)
            let apex = p + Point(0,h*0.65,0)
            let d = h * (0.22-Float(i)*0.04)
            let a = p + Point(-d,0,0), b = p + Point(0,0,d)
            let c = p + Point(d,0,0), e = p + Point(0,0,-d)
            face(.pine,a,b,apex)
            face(.forest,b,c,apex)
            face(.pine,c,e,apex,shade: 0.4)
            face(.forest,e,a,apex,shade: 0.6)
        }
    }

    static func valley() -> Self {
        var m = Self()
        m.box(.river, [0,-27,0], [1100,2,1100])
        for side: Float in [-1,1] {
            m.box(.bank, [0,-25,side*85], [950,3,96])
            m.box(.leaf, [0,-24,side*89], [950,2,96])
        }
        for i in 0..<96 {
            let a = Float(i) * .pi / 48, b = Float(i+1) * .pi / 48
            func point(_ angle: Float, _ radius: Float, _ y: Float) -> Point {
                [radius*cos(angle), y, radius*sin(angle)]
            }
            m.face(.sky, point(a,540,-55), point(b,540,-55), point(b,540,280), point(a,540,280), shade: 0, top: 1)
            for (layer, paint) in [Paint.ridge, .hill, .forest].enumerated() {
                let r = Float(430-layer*155)
                func peak(_ t: Float) -> Point {
                    let wave = sin(7*t+r) + 0.5*cos(19*t) + 0.32*sin(37*t)
                    let height = Float(69-32*layer) + wave*Float(18-layer*4)
                    return point(t,r, height - max(0, 1 - abs(sin(t))*3) * 40)
                }
                let left = point(a,r-42,-28), right = point(b,r-42,-28)
                m.face(paint, left, right, peak(b), shade: 0.42, top: 0.9)
                m.face(paint, left, peak(b), peak(a), shade: 0.65, top: 1)
                if layer == 0 {
                    let l = peak(a), h = peak(b)
                    m.face(.body, l, h, (l+h)/2 - Point(0,9+5*cos(a*17),0), shade: 0.85)
                }
            }
        }
        for i in 0..<48 {
            let center = Point(-425,101,-244)
            func edge(_ n: Int) -> Point {
                let t = Float(n) * .pi / 24
                return center + Point(-12*cos(t),24*sin(t),21*cos(t))
            }
            m.face(.sun, center, edge(i), edge(i+1))
        }
        return m
    }
}
