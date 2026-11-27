import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { AnnotationsController } from "./annotations/annotations.controller.ts";
import { AnnotationsService } from "./annotations/annotations.service.ts";
import { CollectionsController } from "./annotations/collections.controller.ts";
import { CollectionsService } from "./annotations/collections.service.ts";
import { AuthModule } from "./auth/auth.module.ts";
import type { AccountSettings } from "./auth/config.ts";
import { AuthorshipService } from "./compilations/authorship.service.ts";
import { CompilationsController } from "./compilations/compilations.controller.ts";
import { CompilationsService } from "./compilations/compilations.service.ts";
import { DatabaseModule } from "./database.ts";
import { LinksController } from "./links/links.controller.ts";
import { LinksService } from "./links/links.service.ts";
import { CheckpointsService } from "./pdf-builds/checkpoints.service.ts";
import { CompilationSizesService } from "./pdf-builds/compilation-sizes.service.ts";
import { EditionContentService } from "./pdf-builds/edition-content.service.ts";
import { EditionNotesService } from "./pdf-builds/edition-notes.service.ts";
import { EditionTranslatorNotesService } from "./pdf-builds/edition-translator-notes.service.ts";
import { EditionsController } from "./pdf-builds/editions.controller.ts";
import { EditionsService } from "./pdf-builds/editions.service.ts";
import { LayoutOptionsController } from "./pdf-builds/layout-options.controller.ts";
import { ReleasesController } from "./pdf-builds/releases.controller.ts";
import { ReleasesService } from "./pdf-builds/releases.service.ts";
import type { BuildSettings } from "./pdf-builds/settings.ts";
import { BUILD_SETTINGS } from "./pdf-builds/tokens.ts";
import { PublicationsController } from "./publications/publications.controller.ts";
import { PublicationsService } from "./publications/publications.service.ts";
import { SearchController } from "./search/search.controller.ts";
import { SearchService } from "./search/search.service.ts";
import { StudyController } from "./study/study.controller.ts";
import { StudyService } from "./study/study.service.ts";
import { TranslationsController } from "./translations/translations.controller.ts";
import { TranslationsService } from "./translations/translations.service.ts";
import { WidgetController } from "./widget/widget.controller.ts";
import { WidgetService } from "./widget/widget.service.ts";

@Module({
  controllers: [
    TranslationsController,
    CompilationsController,
    PublicationsController,
    EditionsController,
    LayoutOptionsController,
    ReleasesController,
    StudyController,
    SearchController,
    LinksController,
    AnnotationsController,
    CollectionsController,
    WidgetController,
  ],
  providers: [
    TranslationsService,
    CompilationsService,
    AuthorshipService,
    PublicationsService,
    EditionsService,
    CompilationSizesService,
    CheckpointsService,
    EditionNotesService,
    EditionTranslatorNotesService,
    EditionContentService,
    ReleasesService,
    StudyService,
    SearchService,
    LinksService,
    AnnotationsService,
    CollectionsService,
    WidgetService,
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(BUILD_SETTINGS) private readonly builds: BuildSettings) {}

  /**
   * The app on a database (`DATABASE_URL`, or the URL given), with its account and PDF build
   * settings.
   */
  static create(
    accounts: AccountSettings,
    builds: BuildSettings,
    databaseUrl?: string,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [DatabaseModule.forUrl(databaseUrl), AuthModule.forSettings(accounts)],
      providers: [{ provide: BUILD_SETTINGS, useValue: builds }],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    const { full, preview, boost } = this.builds.queues;
    await Promise.all([full.close(), preview.close(), boost.close()]);
  }
}
