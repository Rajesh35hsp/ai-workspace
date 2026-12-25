data "azuread_client_config" "current" {}

resource "random_uuid" "workspace_api_scope" {}

resource "azuread_application" "workspace_api" {
  display_name            = "ai-workspace-api-${var.environment}"
  description             = "Workspace API for the document workspace prototype."
  sign_in_audience        = "AzureADMyOrg"
  identifier_uris         = ["api://ai-workspace-api-${var.environment}"]
  owners                  = [data.azuread_client_config.current.object_id]
  prevent_duplicate_names = true

  api {
    requested_access_token_version = 2

    oauth2_permission_scope {
      admin_consent_description  = "Allow the application to access workspace data on behalf of the signed-in user."
      admin_consent_display_name = "Access workspace data"
      enabled                    = true
      id                         = random_uuid.workspace_api_scope.result
      type                       = "User"
      user_consent_description   = "Allow this application to access workspace data on your behalf."
      user_consent_display_name  = "Access workspace data"
      value                      = "Workspace.Access"
    }
  }
}

resource "azuread_service_principal" "workspace_api" {
  client_id = azuread_application.workspace_api.client_id
  owners    = [data.azuread_client_config.current.object_id]
}

resource "azuread_application" "workspace_spa" {
  display_name            = "ai-workspace-spa-${var.environment}"
  description             = "Angular SPA for the document workspace prototype."
  sign_in_audience        = "AzureADMyOrg"
  owners                  = [data.azuread_client_config.current.object_id]
  prevent_duplicate_names = true

  single_page_application {
    redirect_uris = ["http://localhost:4200/"]
  }

  required_resource_access {
    resource_app_id = azuread_application.workspace_api.client_id

    resource_access {
      id   = random_uuid.workspace_api_scope.result
      type = "Scope"
    }
  }
}

resource "azuread_service_principal" "workspace_spa" {
  client_id = azuread_application.workspace_spa.client_id
  owners    = [data.azuread_client_config.current.object_id]
}
