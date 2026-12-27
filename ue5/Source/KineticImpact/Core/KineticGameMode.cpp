#include "KineticGameMode.h"
#include "Vehicle/KineticCarActor.h"
#include "UI/KineticHUD.h"

AKineticGameMode::AKineticGameMode()
{
	DefaultPawnClass = AKineticCarActor::StaticClass();
	HUDClass = AKineticHUD::StaticClass();
}
