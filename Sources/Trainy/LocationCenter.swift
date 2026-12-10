import CoreLocation
import Foundation
import Observation
import TrainyCore

/// The phone's location, used on the phone only: to show the blue dot on the
/// map and to place your train exactly while you ride it (see `OnBoard`).
/// It is never sent to the Trainy server or anyone else, and never logged.
///
/// Permission is "While Using" only, and asked for the first time you open a
/// train that is running. If you say no, Trainy never asks again and works
/// as it does without location. Updates run only while a running train is on
/// the map and the app is open.
@MainActor
@Observable
final class LocationCenter: NSObject, CLLocationManagerDelegate {
    static let shared = LocationCenter()

    /// What the screen needs right now.
    enum Demand: Equatable {
        /// Nothing running is on the map: no updates.
        case off
        /// A running train is on the map: follow the phone if already allowed.
        case follow
        /// A running train is open: also ask for permission if never asked.
        case ask
    }

    /// True while location updates are on, so the map can show the blue dot.
    private(set) var isFollowing = false
    /// The latest good fix, while following.
    private(set) var location: Coordinate?

    @ObservationIgnored private let manager = CLLocationManager()
    @ObservationIgnored private var demand = Demand.off

    override private init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        manager.distanceFilter = 50
        manager.activityType = .otherNavigation
    }

    func setDemand(_ value: Demand) {
        guard value != demand else { return }
        demand = value
        apply()
    }

    /// True when the phone is on board this trip's train.
    func isOnBoard(_ trip: Trip) -> Bool {
        guard let location else { return false }
        return OnBoard.isOnBoard(trip, at: location)
    }

    /// The trip with its train at the phone's location when you are on board it.
    func placed(_ trip: Trip) -> Trip {
        guard let location, OnBoard.isOnBoard(trip, at: location) else { return trip }
        return OnBoard.placing(trip, at: location)
    }

    private func apply() {
        let status = manager.authorizationStatus
        if demand == .ask, status == .notDetermined {
            // Asked once only: after any answer the status is no longer undetermined.
            manager.requestWhenInUseAuthorization()
            return
        }
        let allowed = status == .authorizedWhenInUse || status == .authorizedAlways
        let run = demand != .off && allowed
        if run, !isFollowing {
            isFollowing = true
            manager.startUpdatingLocation()
        } else if !run, isFollowing {
            isFollowing = false
            manager.stopUpdatingLocation()
            location = nil
        }
    }

    // MARK: CLLocationManagerDelegate (called on the main thread, where the manager was made)

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated { apply() }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        // Skip vague or stale fixes; a train moves a long way in two minutes.
        guard let fix = locations.last,
              fix.horizontalAccuracy >= 0, fix.horizontalAccuracy <= 200,
              fix.timestamp.timeIntervalSinceNow > -120 else { return }
        let coordinate = Coordinate(latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude)
        MainActor.assumeIsolated {
            if isFollowing { location = coordinate }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Usually a moment without a fix; updates carry on by themselves.
    }
}
