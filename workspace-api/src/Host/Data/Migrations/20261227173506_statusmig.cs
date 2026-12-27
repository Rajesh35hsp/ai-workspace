using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WorkspaceApi.Data.Migrations
{
    /// <inheritdoc />
    public partial class statusmig : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "Documents",
                type: "nvarchar(32)",
                maxLength: 32,
                nullable: false,
                defaultValue: "PendingUpload");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Status",
                table: "Documents");
        }
    }
}
