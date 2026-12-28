#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "Components/Button.h"
#include "AetherionTableScreen.generated.h"

class UCanvasPanel;
class UCanvasPanelSlot;
class UImage;
class UBorder;
class UEditableTextBox;
class UTexture2D;
class UVerticalBox;
class UComboBoxString;

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnTableButtonOrder, const FString&, Order);

UCLASS()
class AETHERIONTABLE_API UAetherionOrderButton : public UButton
{
 GENERATED_BODY()
public:
 UPROPERTY() FString OrderId;
 UPROPERTY() FOnTableButtonOrder OnOrder;
 UFUNCTION() void SendOrder();
};

UCLASS()
class AETHERIONTABLE_API UAetherionTableScreen : public UUserWidget
{
 GENERATED_BODY()
protected:
 virtual TSharedRef<SWidget> RebuildWidget() override;
 virtual void NativeConstruct() override;
 virtual void NativeDestruct() override;
 virtual void NativeTick(const FGeometry& Geometry, float DeltaTime) override;
private:
 UPROPERTY() TObjectPtr<UCanvasPanel> Canvas;
 UPROPERTY() TObjectPtr<UImage> Background;
 UPROPERTY() TObjectPtr<UBorder> Panel;
 UPROPERTY() TObjectPtr<UVerticalBox> Content;
 UPROPERTY() TObjectPtr<UEditableTextBox> IntentBox;
 UPROPERTY() TObjectPtr<UTexture2D> DesktopArt;
 UPROPERTY() TObjectPtr<UTexture2D> MobileArt;
 UPROPERTY() TObjectPtr<UTexture2D> ButtonNormal;
 UPROPERTY() TObjectPtr<UTexture2D> ButtonHover;
 UPROPERTY() TObjectPtr<UTexture2D> ButtonPressed;
 UPROPERTY() TObjectPtr<UTexture2D> ButtonDisabled;
 UPROPERTY() TObjectPtr<UEditableTextBox> OriginBox;
 UPROPERTY() TObjectPtr<UEditableTextBox> NameBox;
 UPROPERTY() TObjectPtr<UEditableTextBox> PremiseBox;
 UPROPERTY() TObjectPtr<UComboBoxString> BasisBox;
 bool bPortrait = false;
 bool bReviewing = false;
 FString ReviewIntent;
 void CreateTree();
 void Arrange(bool bMobile);
 UTexture2D* LoadArt(const FString& Filename);
 UFUNCTION() void Refresh();
 UFUNCTION() void OnOrder(const FString& Order);
 UFUNCTION() void SubmitIntent();
 UFUNCTION() void ChangeLanguage();
 UFUNCTION() void Reveal();
 UFUNCTION() void ConnectTable();
 UFUNCTION() void RetryTable();
 UFUNCTION() void CreateTable();
 UFUNCTION() void EditTablePremise();
 UFUNCTION() void ConfirmIntent();
 UFUNCTION() void CancelIntent();
};
