from backend.modules.vehicles.repo import VehicleRepository


class VehicleService:

    def __init__(self, repo: VehicleRepository):
        self.repo = repo